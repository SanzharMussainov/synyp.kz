// The commission calculation of one teacher from the ledger: weekly estimates, pending
// week revision cases and the lines of the next statement. Shared by the public
// application (preview, requests) and by the trusted administrative tool, which issues
// statements from it (src/admin-tools/statement-issue-confirm.ts, migration
// 202611130004). Relative imports only: the tool runs outside the Next.js build.
import { createHash } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client";
import {
  commissionWeek,
  localLessonDate,
  weeklyLessonTarget,
} from "./weekly-calculation";
import { calculate } from "./calculation";
type Tx = Prisma.TransactionClient;
export async function calculation(tx: Tx, teacherId: string) {
  const events = await tx.tuitionEvent.findMany({
    where: { teacherId },
    include: { review: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const terms = await tx.parentGroupRelationship.findMany({
    where: { group: { teacherId } },
  });
  const targets = calculate(
    events,
    terms.filter((t) => t.tariff === "LEGACY_THREE_MONTH_PERCENT"),
  );
  const lessons = await tx.commissionLesson.findMany({
    where: { enrollment: { relationship: { group: { teacherId } } } },
    orderBy: [{ localDate: "asc" }, { startMinute: "asc" }],
  });
  const weekRevisions = await tx.commissionWeekRevision.findMany({
    where: { relationship: { group: { teacherId } } },
    include: { sources: true },
    orderBy: [{ relationshipId: "asc" }, { sequence: "asc" }],
  });
  const previous = await tx.financeLine.findMany({
    where: { statement: { teacherId } },
    include: { compensations: true },
  });
  // Everything billed for a relationship so far: issued lines and cancellations.
  const billedFor = (relationshipId: string, serviceMonth?: string) =>
    previous
      .filter(
        (p) =>
          p.relationshipId === relationshipId &&
          (serviceMonth === undefined || p.serviceMonth === serviceMonth),
      )
      .reduce(
        (s, p) =>
          s +
          p.amountTiyn +
          p.compensations.reduce((v, c) => v + c.amountTiyn, 0n),
        0n,
      );
  // ONE_WEEK_LESSON_VALUE (owner decision of 8 November 2026):
  // until the first weekly line of a relationship is issued, the week starts at the
  // earliest local date of a conducted lesson with an approved payment and may move
  // earlier when such a lesson is approved later. Issue fixes weekStart. After that an
  // earlier approved lesson never changes issued data; it becomes an anchor review
  // case with the current and the proposed calculation for the administrator.
  // An APPROVED CommissionWeekRevision (MFA administrator) moves the week in force;
  // the difference is billed against everything already billed for the relationship.
  const weeklyEstimates = new Map<
    string,
    {
      preliminary: bigint;
      confirmed: bigint;
      paidLessonCount: number;
      start: string;
      end: string;
      fixed: boolean;
    }
  >();
  const anchorReviews: {
    relationshipId: string;
    decisionKey: string;
    sequence: number;
    fixedStart: string;
    fixedEnd: string;
    proposedStart: string;
    proposedEnd: string;
    currentTiyn: bigint;
    proposedTiyn: bigint;
    differenceTiyn: bigint;
    billedTiyn: bigint;
    nextLineTiyn: bigint;
    pendingDeclarations: number;
    lessons: {
      lessonId: string;
      localDate: string;
      netTiyn: bigint;
      previous: boolean;
      proposed: boolean;
    }[];
    sources: {
      eventId: string;
      lessonId: string;
      window: "PREVIOUS" | "PROPOSED" | "BOTH";
    }[];
  }[] = [];
  const day = (d: Date) => d.toISOString().slice(0, 10);
  for (const t of terms) {
    if (t.tariff !== "ONE_WEEK_LESSON_VALUE" || !t.agreedTimezone) continue;
    const own = lessons.filter((l) => l.relationshipId === t.id);
    const paidDates = (keep: (e: (typeof events)[number]) => boolean) =>
      own
        .filter(
          (l) =>
            l.conducted &&
            events.some(
              (e) => e.lessonId === l.id && e.kind === "PAYMENT" && keep(e),
            ),
        )
        .map((l) => day(l.localDate))
        .sort();
    const approvedDates = paidDates((e) => e.review?.decision === "APPROVED");
    const declaredDates = paidDates((e) => e.review?.decision !== "REJECTED");
    const ownRevisions = weekRevisions.filter((r) => r.relationshipId === t.id);
    const inForce = ownRevisions.findLast((r) => r.decision === "APPROVED");
    const fixed = inForce
      ? day(inForce.proposedStart)
      : t.weekStart
        ? day(t.weekStart)
        : null;
    const anchor = fixed ?? approvedDates[0] ?? null;
    const preliminaryAnchor = fixed ?? declaredDates[0] ?? null;
    if (!preliminaryAnchor) continue;
    const rowsFor = (keep: (e: (typeof events)[number]) => boolean) =>
      own.map((l) => {
        const counted = events.filter(
          (e) => e.lessonId === l.id && e.kind !== "REVERSAL" && keep(e),
        );
        return {
          id: l.id,
          localDate: day(l.localDate),
          conducted: l.conducted,
          approvedPaidTiyn: counted
            .filter((e) => e.kind === "PAYMENT")
            .reduce((v, e) => v + e.amountTiyn, 0n),
          approvedRefundTiyn: counted
            .filter((e) => e.kind === "REFUND")
            .reduce((v, e) => v + e.amountTiyn, 0n),
        };
      });
    const approved = (e: (typeof events)[number]) =>
      e.review?.decision === "APPROVED";
    const rows = rowsFor(approved);
    const net = anchor ? weeklyLessonTarget(anchor, rows) : 0n;
    const preliminary = weeklyLessonTarget(
      preliminaryAnchor,
      rowsFor((e) => e.review?.decision !== "REJECTED"),
    );
    const week = commissionWeek(anchor ?? preliminaryAnchor);
    weeklyEstimates.set(t.id, {
      preliminary,
      confirmed: net,
      paidLessonCount: rows.filter(
        (row) =>
          row.conducted &&
          row.localDate >= week.start &&
          row.localDate <= week.end &&
          row.approvedPaidTiyn > row.approvedRefundTiyn,
      ).length,
      start: week.start,
      end: week.end,
      fixed: Boolean(fixed),
    });
    if (fixed && approvedDates[0] && approvedDates[0] < fixed) {
      // The whole period is recalculated: lessons may leave and enter the window.
      const proposedStart = approvedDates[0];
      const proposed = weeklyLessonTarget(proposedStart, rows);
      const was = commissionWeek(fixed),
        next = commissionWeek(proposedStart);
      const inside = (d: string, w: { start: string; end: string }) =>
        d >= w.start && d <= w.end;
      const conducted = own.filter((l) => l.conducted);
      const sources = events
        .filter((e) => e.lessonId && approved(e) && e.kind !== "REVERSAL")
        .flatMap((e) => {
          const l = conducted.find((x) => x.id === e.lessonId);
          if (!l) return [];
          const d = day(l.localDate),
            p = inside(d, was),
            q = inside(d, next);
          if (!p && !q) return [];
          return [
            {
              eventId: e.id,
              lessonId: l.id,
              window: (p && q ? "BOTH" : p ? "PREVIOUS" : "PROPOSED") as
                "PREVIOUS" | "PROPOSED" | "BOTH",
            },
          ];
        })
        // Code-unit order, as ORDER BY ... COLLATE "C" in synyp_record_week_revision().
        .sort((a, b) =>
          a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0,
        );
      // Same evidence, same key: a decided case is not proposed again, new evidence
      // (another approved payment or refund in either window) opens a new revision.
      const decisionKey = createHash("sha256")
        .update(
          JSON.stringify([
            t.id,
            fixed,
            proposedStart,
            sources.map((x) => x.eventId + ":" + x.window),
          ]),
        )
        .digest("hex");
      if (!ownRevisions.some((r) => r.decisionKey === decisionKey)) {
        const billedTiyn = billedFor(t.id);
        anchorReviews.push({
          relationshipId: t.id,
          decisionKey,
          sequence: ownRevisions.length + 1,
          fixedStart: fixed,
          fixedEnd: was.end,
          proposedStart,
          proposedEnd: next.end,
          currentTiyn: net,
          proposedTiyn: proposed,
          differenceTiyn: proposed - net,
          billedTiyn,
          nextLineTiyn: proposed - billedTiyn,
          pendingDeclarations: events.filter(
            (e) => e.relationshipId === t.id && !e.review,
          ).length,
          lessons: rows
            .filter((r) => r.conducted)
            .map((r) => ({
              lessonId: r.id,
              localDate: r.localDate,
              netTiyn: r.approvedPaidTiyn - r.approvedRefundTiyn,
              previous: inside(r.localDate, was),
              proposed: inside(r.localDate, next),
            }))
            .filter((r) => r.previous || r.proposed || r.localDate < fixed),
          sources,
        });
      }
    }
    if (anchor && week.end < localLessonDate(new Date(), t.agreedTimezone)) {
      const inWeek = new Set(
        own
          .filter((l) => {
            const d = day(l.localDate);
            return d >= week.start && d <= week.end;
          })
          .map((l) => l.id),
      );
      targets.push({
        relationshipId: t.id,
        serviceMonth: anchor.slice(0, 7),
        netTiyn: net,
        targetTiyn: net,
        rateBps: 0,
        monthLimit: 1,
        qualifyingPosition: null,
        eventIds: events
          .filter(
            (e) =>
              e.lessonId &&
              inWeek.has(e.lessonId) &&
              approved(e) &&
              e.kind !== "REVERSAL",
          )
          .map((e) => e.id),
      });
    }
  }
  return {
    events,
    lessons,
    terms,
    weeklyEstimates,
    anchorReviews,
    weekRevisions,
    lines: targets.map((a) => {
      // A weekly relationship has one commission whatever month its week falls in:
      // after a revision moves the week across months the new line is the difference
      // against everything billed for the relationship, never a second commission.
      const weekly =
        terms.find((t) => t.id === a.relationshipId)?.tariff ===
        "ONE_WEEK_LESSON_VALUE";
      const billed = billedFor(
        a.relationshipId,
        weekly ? undefined : a.serviceMonth,
      );
      return { ...a, previousTiyn: billed, amountTiyn: a.targetTiyn - billed };
    }),
  };
}

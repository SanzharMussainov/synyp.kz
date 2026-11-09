import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { requireUser } from "@/modules/auth/service";
import { DomainError } from "@/modules/auth/errors";
import { financeSchema } from "./validation";
import {
  commissionWeek,
  localLessonDate,
  weeklyLessonTarget,
} from "./weekly-calculation";
import { calculate } from "./calculation";
type Tx = Prisma.TransactionClient;
const conflict = (m = "Финансовые данные изменились. Обновите страницу.") =>
  new DomainError(409, m);
async function calculation(tx: Tx, teacherId: string) {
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
async function settle(tx: Tx, teacherId: string) {
  const statements = await tx.financeStatement.findMany({
    where: { teacherId, amountTiyn: { gt: 0 } },
    include: { actions: true, allocations: true },
    orderBy: [{ billingMonth: "asc" }, { id: "asc" }],
  });
  const credits = await tx.financeCredit.findMany({
    where: { teacherId },
    include: { allocations: true, reversal: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  for (const credit of credits) {
    let available =
      credit.amountTiyn -
      credit.allocations.reduce((s, a) => s + a.amountTiyn, 0n) -
      (credit.reversal?.amountTiyn || 0n);
    for (const statement of statements) {
      if (available <= 0n) break;
      if (statement.actions.some((a) => a.kind === "CANCEL")) continue;
      const due =
        statement.amountTiyn -
        statement.allocations.reduce((s, a) => s + a.amountTiyn, 0n);
      if (due <= 0n) continue;
      const used = due < available ? due : available;
      const entry = await tx.financeAllocation.create({
        data: {
          creditId: credit.id,
          statementId: statement.id,
          amountTiyn: used,
        },
      });
      statement.allocations.push(entry);
      available -= used;
    }
  }
}
export async function financeCommand(headers: Headers, input: unknown) {
  const actor = await requireUser(headers, ["TEACHER", "ADMIN"]),
    c = financeSchema.parse(input);
  const adminAction =
    ["review", "issue", "review-transfer", "week-revision"].includes(
      c.action,
    ) ||
    (c.action === "statement-action" && c.kind !== "DISPUTE");
  if (adminAction && actor.role !== "ADMIN")
    throw new DomainError(403, "Требуется администратор.");
  if (
    ["lesson", "pay-lesson", "declare", "refund", "report-transfer"].includes(
      c.action,
    ) &&
    actor.role !== "TEACHER"
  )
    throw new DomainError(403, "Декларацию подаёт преподаватель.");
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify(
        Object.fromEntries(
          Object.entries(c).sort(([a], [b]) => a.localeCompare(b)),
        ),
      ),
    )
    .digest("hex");
  try {
    return await db.$transaction(
      async (tx) => {
        const users = await tx.$queryRaw<
          { role: string }[]
        >`SELECT "role" FROM "User" WHERE "id"=${actor.id} AND "suspended"=false AND "emailVerified"=true FOR SHARE`;
        if (users[0]?.role !== actor.role)
          throw new DomainError(403, "Доступ запрещён.");
        // Actor idempotency serialisation is taken before the teacher settlement lock.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"finance-request:" + actor.id},0))`;
        const replay = await tx.financeRequest.findUnique({
          where: {
            actorId_requestId: { actorId: actor.id, requestId: c.requestId },
          },
        });
        if (replay) {
          if (replay.fingerprint !== fingerprint)
            throw conflict("Ключ запроса уже использован с другими данными.");
          return { id: replay.resultId };
        }
        let teacherId: string | undefined;
        if (c.action === "declare" || c.action === "lesson") {
          const e = await tx.enrollment.findUnique({
            where: { id: c.enrollmentId },
            include: {
              relationship: { include: { group: true } },
              application: true,
            },
          });
          if (
            e?.application?.status === "APPROVED" &&
            (c.action === "lesson"
              ? e.relationship.tariff === "ONE_WEEK_LESSON_VALUE"
              : e.relationship.tariff === "LEGACY_THREE_MONTH_PERCENT" &&
                e.relationship.commissionRateBps !== null)
          )
            teacherId = e.relationship.group.teacherId;
        } else if (c.action === "pay-lesson") {
          teacherId = (
            await tx.commissionLesson.findUnique({
              where: { id: c.lessonId },
              select: {
                enrollment: {
                  select: {
                    relationship: {
                      select: { group: { select: { teacherId: true } } },
                    },
                  },
                },
              },
            })
          )?.enrollment.relationship.group.teacherId;
        } else if (c.action === "refund" || c.action === "review") {
          const e = await tx.tuitionEvent.findUnique({
            where: { id: c.action === "refund" ? c.originalId : c.eventId },
          });
          teacherId = e?.teacherId;
        } else if (c.action === "issue") teacherId = c.teacherId;
        else if (c.action === "week-revision")
          teacherId = (
            await tx.parentGroupRelationship.findUnique({
              where: { id: c.relationshipId },
              select: { group: { select: { teacherId: true } } },
            })
          )?.group.teacherId;
        else if (c.action === "review-transfer")
          teacherId = (
            await tx.financeTransfer.findUnique({
              where: { id: c.transferId },
              include: { statement: true },
            })
          )?.statement.teacherId;
        else
          teacherId = (
            await tx.financeStatement.findUnique({
              where: { id: c.statementId },
            })
          )?.teacherId;
        if (!teacherId || (actor.role === "TEACHER" && teacherId !== actor.id))
          throw new DomainError(404, "Финансовая запись не найдена.");
        const teacherRows = await tx.$queryRaw<
          { id: string }[]
        >`SELECT "id" FROM "User" WHERE "id"=${teacherId} AND "role"='TEACHER' FOR SHARE`;
        if (!teacherRows.length)
          throw new DomainError(404, "Преподаватель не найден.");
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"finance-teacher:" + teacherId},0))`;
        let resultId = "";
        if (c.action === "lesson" || c.action === "pay-lesson") {
          let lesson;
          if (c.action === "lesson") {
            const en = await tx.enrollment.findUniqueOrThrow({
              where: { id: c.enrollmentId },
              include: { relationship: true },
            });
            let terms = en.relationship;
            if (terms.agreedLessonTiyn === null) {
              const group = await tx.group.findUniqueOrThrow({
                where: { id: terms.groupId },
                select: {
                  publishedRevision: {
                    select: { id: true, status: true, lessonPriceTiyn: true },
                  },
                },
              });
              const revision = group.publishedRevision;
              if (revision?.status === "APPROVED" && revision.lessonPriceTiyn) {
                terms = await tx.parentGroupRelationship.update({
                  where: { id: terms.id },
                  data: { agreedLessonTiyn: revision.lessonPriceTiyn },
                });
                await tx.auditEvent.create({
                  data: {
                    actorId: actor.id,
                    action: "finance.terms.approved-revision." + revision.id,
                    targetId: terms.id,
                  },
                });
              }
            }
            if (!terms.agreedLessonTiyn || !terms.agreedTimezone)
              throw conflict("Сначала укажите согласованную цену занятия.");
            if (
              c.localDate <
                localLessonDate(en.startedAt, terms.agreedTimezone) ||
              c.localDate >
                localLessonDate(en.endedAt ?? new Date(), terms.agreedTimezone)
            )
              throw conflict("Дата занятия за пределами участия.");
            if (
              BigInt(c.amountKzt) !== terms.agreedLessonTiyn &&
              c.priceBasis !== "WRITTEN_AGREEMENT"
            )
              throw conflict(
                "Для индивидуальной цены требуется согласованное письменное основание.",
              );
            const [h, m] = c.startTime.split(":").map(Number);
            lesson = await tx.commissionLesson.create({
              data: {
                enrollmentId: en.id,
                relationshipId: terms.id,
                localDate: new Date(c.localDate + "T00:00:00Z"),
                startMinute: h! * 60 + m!,
                priceTiyn: BigInt(c.amountKzt),
                conducted: c.status !== "CANCELLED",
                priceSource:
                  BigInt(c.amountKzt) === terms.agreedLessonTiyn
                    ? "ENROLLMENT_TERMS"
                    : "AGREED_OVERRIDE",
              },
            });
          } else
            lesson = await tx.commissionLesson.findUniqueOrThrow({
              where: { id: c.lessonId },
            });
          if (!lesson.conducted && c.action === "pay-lesson")
            throw conflict("Отменённое занятие нельзя оплатить.");
          resultId = lesson.id;
          if (c.action === "pay-lesson" || c.status === "PAID") {
            resultId = (
              await tx.tuitionEvent.create({
                data: {
                  teacherId,
                  relationshipId: lesson.relationshipId,
                  enrollmentId: lesson.enrollmentId,
                  lessonId: lesson.id,
                  serviceMonth: lesson.localDate.toISOString().slice(0, 7),
                  amountTiyn: lesson.priceTiyn,
                  kind: "PAYMENT",
                  reason: "PAYMENT_RECEIVED",
                },
              })
            ).id;
          }
        } else if (c.action === "declare") {
          const e = await tx.enrollment.findUniqueOrThrow({
            where: { id: c.enrollmentId },
            include: { relationship: true },
          });
          await tx.$queryRaw`SELECT "id" FROM "ParentGroupRelationship" WHERE "id"=${e.relationshipId} FOR UPDATE`;
          resultId = (
            await tx.tuitionEvent.create({
              data: {
                teacherId,
                relationshipId: e.relationshipId,
                enrollmentId: e.id,
                serviceMonth: c.serviceMonth,
                kind: "PAYMENT",
                amountTiyn: BigInt(c.amountKzt),
                reason: c.reason,
              },
            })
          ).id;
        } else if (c.action === "refund") {
          const original = await tx.tuitionEvent.findUniqueOrThrow({
            where: { id: c.originalId },
            include: {
              review: true,
              corrections: { include: { corrections: true } },
            },
          });
          if (
            original.kind !== "PAYMENT" ||
            original.review?.decision !== "APPROVED"
          )
            throw conflict("Возврат возможен только по проверенной оплате.");
          const refunded = original.corrections
            .filter((e) => e.kind === "REFUND")
            .reduce(
              (s, e) =>
                s +
                e.amountTiyn -
                e.corrections
                  .filter((r) => r.kind === "REVERSAL")
                  .reduce((v, r) => v + r.amountTiyn, 0n),
              0n,
            );
          if (BigInt(c.amountKzt) > original.amountTiyn - refunded)
            throw conflict(
              "Возврат превышает невозвращённую сумму (включая ожидающие возвраты).",
            );
          resultId = (
            await tx.tuitionEvent.create({
              data: {
                teacherId,
                relationshipId: original.relationshipId,
                enrollmentId: original.enrollmentId,
                lessonId: original.lessonId,
                serviceMonth: original.serviceMonth,
                kind: "REFUND",
                originalId: original.id,
                amountTiyn: BigInt(c.amountKzt),
                reason: c.reason,
              },
            })
          ).id;
        } else if (c.action === "review") {
          const e = await tx.tuitionEvent.findUniqueOrThrow({
            where: { id: c.eventId },
            include: { review: true },
          });
          if (e.review || e.kind === "REVERSAL")
            throw conflict("Декларация уже проверена.");
          if (c.decision === "APPROVED" && c.reason !== "VERIFIED")
            throw new DomainError(400, "Подтвердите проверку декларации.");
          if (c.decision === "REJECTED" && c.reason === "VERIFIED")
            throw new DomainError(400, "Укажите причину отклонения.");
          await tx.tuitionReview.create({
            data: {
              eventId: e.id,
              actorId: actor.id,
              decision: c.decision,
              reason: c.reason,
            },
          });
          if (c.decision === "APPROVED" && e.kind === "PAYMENT" && e.lessonId) {
            const lesson = await tx.commissionLesson.findUniqueOrThrow({
              where: { id: e.lessonId },
            });
            const rel = await tx.parentGroupRelationship.findUniqueOrThrow({
              where: { id: e.relationshipId },
            });
            if (
              !rel.weekStart &&
              (await tx.tuitionEvent.count({
                where: {
                  relationshipId: e.relationshipId,
                  kind: "PAYMENT",
                  review: null,
                  lesson: { localDate: { lt: lesson.localDate } },
                },
              }))
            )
              throw conflict(
                "Сначала проверьте более раннюю декларацию занятия.",
              );
            // weekStart is no longer set here: before the first issued line the week
            // is derived from the earliest approved conducted lesson (calculation()).
            // A lesson earlier than an already fixed week is recorded for review.
            const inForce = await tx.commissionWeekRevision.findFirst({
              where: { relationshipId: rel.id, decision: "APPROVED" },
              orderBy: { sequence: "desc" },
            });
            const start = inForce?.proposedStart ?? rel.weekStart;
            if (start && lesson.conducted && lesson.localDate < start)
              await tx.auditEvent.create({
                data: {
                  actorId: actor.id,
                  action: "finance.week.earlier-lesson-after-issue",
                  targetId: rel.id,
                },
              });
          }
          if (c.decision === "REJECTED")
            await tx.tuitionEvent.create({
              data: {
                teacherId,
                relationshipId: e.relationshipId,
                enrollmentId: e.enrollmentId,
                lessonId: e.lessonId,
                serviceMonth: e.serviceMonth,
                kind: "REVERSAL",
                originalId: e.id,
                amountTiyn: e.amountTiyn,
                reason: c.reason,
                review: {
                  create: {
                    actorId: actor.id,
                    decision: "APPROVED",
                    reason: "AUTOMATIC_REVERSAL",
                  },
                },
              },
            });
          if (c.decision === "APPROVED" && e.kind === "REFUND" && e.lessonId) {
            const state = await calculation(tx, teacherId);
            if (state.weeklyEstimates.get(e.relationshipId)?.confirmed === 0n) {
              await tx.auditEvent.create({
                data: {
                  actorId: actor.id,
                  action: "finance.week.fully-refunded-review",
                  targetId: e.relationshipId,
                },
              });
            }
          }
          resultId = e.id;
        } else if (c.action === "week-revision") {
          if (
            (c.decision === "APPROVED") !==
            (c.reason === "LATE_DECLARATION_VERIFIED")
          )
            throw new DomainError(400, "Укажите основание решения.");
          const calc = await calculation(tx, teacherId);
          if (calc.weekRevisions.some((r) => r.decisionKey === c.decisionKey))
            throw conflict("Решение по этому пересмотру уже принято.");
          const found = calc.anchorReviews.find(
            (r) => r.relationshipId === c.relationshipId,
          );
          if (!found || found.decisionKey !== c.decisionKey)
            throw conflict("Расчёт пересмотра изменился. Обновите страницу.");
          if (
            c.billedBeforeTiyn !== undefined &&
            BigInt(c.billedBeforeTiyn) !== found.billedTiyn
          )
            throw conflict(
              "Выставленная сумма изменилась. Проверьте новый расчёт.",
            );
          if (found.pendingDeclarations)
            throw conflict("Сначала проверьте все декларации этой связи.");
          // The database recomputes the whole decision from the ledger under the
          // relationship lock and refuses if it differs from what was shown
          // (migration 202611090001_secure_week_revision). MFA was checked above.
          const [revision] = await tx.$queryRaw<{ id: string }[]>`
              SELECT public.synyp_record_week_revision(
                ${found.relationshipId}, ${found.decisionKey}, ${found.billedTiyn}::bigint,
                ${c.decision}::"FinanceDecision", ${c.reason}, ${actor.id}
              ) AS "id"`.catch((error: unknown) => {
            if (
              error instanceof Prisma.PrismaClientKnownRequestError &&
              error.code === "P2010"
            )
              throw conflict(
                "База данных не подтвердила расчёт пересмотра. Обновите страницу.",
              );
            throw error;
          });
          if (!revision) throw conflict();
          await tx.auditEvent.create({
            data: {
              actorId: actor.id,
              action: `finance.week.revision-${c.decision.toLowerCase()}.${found.fixedStart}.${found.proposedStart}`,
              targetId: found.relationshipId,
            },
          });
          resultId = revision.id;
        } else if (c.action === "issue") {
          const latest = await tx.financeStatement.findFirst({
            where: { teacherId },
            orderBy: { billingMonth: "desc" },
          });
          if (latest && c.billingMonth <= latest.billingMonth)
            throw conflict(
              "Одна ведомость в месяц; корректировки выпускаются в следующем месяце.",
            );
          const calc = await calculation(tx, teacherId);
          if (calc.events.some((e) => !e.review))
            throw conflict(
              "Сначала проверьте все декларации и возвраты преподавателя.",
            );
          const changed = calc.lines.filter((l) => l.amountTiyn !== 0n);
          if (!changed.length)
            throw conflict("Нет новых начислений или корректировок.");
          const total = changed.reduce((s, l) => s + l.amountTiyn, 0n);
          const statement = await tx.financeStatement.create({
            data: {
              teacherId,
              billingMonth: c.billingMonth,
              amountTiyn: total,
              issuedBy: actor.id,
            },
          });
          for (const l of changed)
            await tx.financeLine.create({
              data: {
                statementId: statement.id,
                relationshipId: l.relationshipId,
                serviceMonth: l.serviceMonth,
                netTiyn: l.netTiyn,
                targetTiyn: l.targetTiyn,
                previousTiyn: l.previousTiyn,
                amountTiyn: l.amountTiyn,
                tariff: calc.terms.find((t) => t.id === l.relationshipId)!
                  .tariff,
                rateBps: l.rateBps,
                monthLimit: l.monthLimit,
                qualifyingPosition: l.qualifyingPosition,
                sources: { create: l.eventIds.map((eventId) => ({ eventId })) },
              },
            });
          // The first issued weekly line fixes the start of the commission week.
          for (const l of changed) {
            const estimate = calc.weeklyEstimates.get(l.relationshipId);
            if (!estimate || estimate.fixed) continue;
            const fixed = await tx.parentGroupRelationship.updateMany({
              where: {
                id: l.relationshipId,
                tariff: "ONE_WEEK_LESSON_VALUE",
                weekStart: null,
              },
              data: { weekStart: new Date(estimate.start + "T00:00:00Z") },
            });
            if (fixed.count)
              await tx.auditEvent.create({
                data: {
                  actorId: actor.id,
                  action: "finance.week.start-fixed." + estimate.start,
                  targetId: l.relationshipId,
                },
              });
          }
          if (total < 0n)
            await tx.financeCredit.create({
              data: {
                teacherId,
                statementId: statement.id,
                amountTiyn: -total,
              },
            });
          await settle(tx, teacherId);
          resultId = statement.id;
        } else if (c.action === "report-transfer") {
          const s = await tx.financeStatement.findUniqueOrThrow({
            where: { id: c.statementId },
            include: { actions: true },
          });
          if (s.amountTiyn <= 0n || s.actions.some((a) => a.kind === "CANCEL"))
            throw conflict("По этой ведомости перевод не принимается.");
          resultId = (
            await tx.financeTransfer.create({
              data: {
                statementId: s.id,
                amountTiyn: BigInt(c.amountKzt),
                paymentDate: c.paymentDate,
              },
            })
          ).id;
        } else if (c.action === "review-transfer") {
          const transfer = await tx.financeTransfer.findUniqueOrThrow({
            where: { id: c.transferId },
            include: {
              decision: true,
              statement: { include: { actions: true } },
            },
          });
          if (transfer.decision) throw conflict("Перевод уже рассмотрен.");
          if (c.decision === "APPROVED") {
            if (c.bankReference.length < 6 || c.reason !== "BANK_RECEIPT")
              throw new DomainError(
                400,
                "Укажите уникальный идентификатор фактического банковского поступления.",
              );
            if (transfer.statement.actions.some((a) => a.kind === "CANCEL"))
              throw conflict(
                "Ведомость отменена. Уточните назначение платежа.",
              );
            const receipt = await tx.financeReceipt.create({
              data: {
                transferId: transfer.id,
                bankReference: c.bankReference,
                amountTiyn: transfer.amountTiyn,
                actorId: actor.id,
              },
            });
            await tx.financeCredit.create({
              data: {
                teacherId,
                receiptId: receipt.id,
                amountTiyn: receipt.amountTiyn,
              },
            });
          } else if (c.reason !== "NOT_CONFIRMED")
            throw new DomainError(400, "Укажите причину отказа.");
          await tx.financeTransferDecision.create({
            data: {
              transferId: transfer.id,
              decision: c.decision,
              actorId: actor.id,
              reason: c.reason,
            },
          });
          await settle(tx, teacherId);
          resultId = transfer.id;
        } else {
          const s = await tx.financeStatement.findUniqueOrThrow({
            where: { id: c.statementId },
            include: {
              actions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
              lines: true,
              allocations: true,
              credits: { include: { allocations: true } },
            },
          });
          if (s.actions.some((a) => a.kind === "CANCEL"))
            throw conflict("Ведомость отменена.");
          const disputed =
            s.actions.find((a) => a.kind === "DISPUTE" || a.kind === "RESOLVE")
              ?.kind === "DISPUTE";
          if (
            c.kind === "DISPUTE" &&
            (disputed || c.reason !== "AMOUNT_DISAGREEMENT")
          )
            throw conflict("Спор уже открыт или причина неверна.");
          if (
            c.kind === "RESOLVE" &&
            (!disputed || c.reason !== "REVIEW_COMPLETED")
          )
            throw conflict("Нет открытого спора.");
          if (
            c.kind === "CANCEL" &&
            !["DUPLICATE_STATEMENT", "WRONG_PERIOD"].includes(c.reason)
          )
            throw new DomainError(400, "Укажите причину отмены ведомости.");
          if (
            c.kind === "CANCEL" &&
            s.credits.some((x) => x.allocations.length)
          )
            throw conflict(
              "Кредит этой ведомости уже использован. Нужна корректировка деклараций в новой ведомости.",
            );
          const action = await tx.financeStatementAction.create({
            data: {
              statementId: s.id,
              actorId: actor.id,
              kind: c.kind,
              reason: c.reason,
            },
          });
          if (c.kind === "CANCEL") {
            for (const line of s.lines)
              await tx.financeCompensation.create({
                data: {
                  lineId: line.id,
                  actionId: action.id,
                  amountTiyn: -line.amountTiyn,
                },
              });
            for (const credit of s.credits)
              await tx.financeCreditReversal.create({
                data: {
                  creditId: credit.id,
                  actionId: action.id,
                  amountTiyn: credit.amountTiyn,
                },
              });
            const paid = s.allocations.reduce((v, a) => v + a.amountTiyn, 0n);
            if (paid > 0n)
              await tx.financeCredit.create({
                data: { teacherId, actionId: action.id, amountTiyn: paid },
              });
            await settle(tx, teacherId);
          }
          resultId = action.id;
        }
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            targetId: resultId,
            action: `finance.${c.action}${"reason" in c ? "." + c.reason : ""}`,
          },
        });
        await tx.financeRequest.create({
          data: {
            actorId: actor.id,
            requestId: c.requestId,
            fingerprint,
            resultId,
          },
        });
        return { id: resultId };
      },
      { timeout: 30000 },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ["P2002", "P2034"].includes(error.code)
    )
      throw conflict(
        "Повторный перевод, запрос или конфликт изменения данных.",
      );
    throw error;
  }
}
export async function financeData(headers: Headers, teacherId?: string) {
  const user = await requireUser(headers, ["TEACHER", "ADMIN"]);
  if (user.role === "TEACHER" && teacherId && teacherId !== user.id)
    throw new DomainError(403, "Доступ запрещён.");
  const id = user.role === "TEACHER" ? user.id : teacherId;
  if (!id)
    return {
      kind: "teachers" as const,
      items: await db.user.findMany({
        where: { role: "TEACHER" },
        select: { id: true, name: true },
        orderBy: { createdAt: "desc" },
      }),
    };
  const owner = await db.user.findFirst({
    where: { id, role: "TEACHER" },
    select: { id: true, name: true },
  });
  if (!owner) throw new DomainError(404, "Преподаватель не найден.");
  return db.$transaction(
    async (tx) => {
      const calc = await calculation(tx, id);
      const statements = await tx.financeStatement.findMany({
        where: { teacherId: id },
        // Explicit order for every relation: PostgreSQL guarantees none otherwise,
        // and the page and CSV must show issued documents identically each time.
        include: {
          lines: {
            include: {
              sources: { orderBy: { eventId: "asc" } },
              compensations: { orderBy: { id: "asc" } },
            },
            orderBy: [{ serviceMonth: "asc" }, { id: "asc" }],
          },
          actions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
          allocations: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
          transfers: {
            include: { decision: true, receipt: true },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          },
        },
        orderBy: { billingMonth: "desc" },
      });
      const credits = await tx.financeCredit.findMany({
        where: { teacherId: id },
        include: { allocations: true, reversal: true },
      });
      const balance = credits.reduce(
        (s, c) =>
          s +
          c.amountTiyn -
          c.allocations.reduce((v, a) => v + a.amountTiyn, 0n) -
          (c.reversal?.amountTiyn || 0n),
        0n,
      );
      const enrollments = await tx.enrollment.findMany({
        where: {
          relationship: { group: { teacherId: id } },
          application: { status: "APPROVED" },
        },
        select: {
          id: true,
          relationshipId: true,
          application: { select: { revision: { select: { title: true } } } },
        },
        orderBy: { startedAt: "desc" },
      });
      return {
        kind: "finance" as const,
        owner,
        role: user.role,
        events: calc.events,
        lessons: calc.lessons,
        terms: calc.terms,
        weeklyEstimates: calc.weeklyEstimates,
        // Pending revision cases and decision authors are administrator data.
        anchorReviews: user.role === "ADMIN" ? calc.anchorReviews : [],
        weekRevisions: calc.weekRevisions.map((r) => ({
          id: r.id,
          relationshipId: r.relationshipId,
          sequence: r.sequence,
          previousStart: r.previousStart,
          proposedStart: r.proposedStart,
          previousTargetTiyn: r.previousTargetTiyn,
          proposedTargetTiyn: r.proposedTargetTiyn,
          differenceTiyn: r.differenceTiyn,
          decision: r.decision,
          reason: r.reason,
          createdAt: r.createdAt,
          actorId: user.role === "ADMIN" ? r.actorId : null,
        })),
        preview: calc.lines,
        creditTiyn: balance,
        enrollments,
        statements: statements.map((s) => {
          const cancelled = s.actions.some((a) => a.kind === "CANCEL"),
            paid = s.allocations.reduce((v, a) => v + a.amountTiyn, 0n);
          return {
            ...s,
            paidTiyn: paid,
            dueTiyn: cancelled || s.amountTiyn <= 0n ? 0n : s.amountTiyn - paid,
            disputed:
              s.actions.find(
                (a) => a.kind === "DISPUTE" || a.kind === "RESOLVE",
              )?.kind === "DISPUTE",
            cancelled,
          };
        }),
      };
    },
    { isolationLevel: "RepeatableRead", timeout: 30000 },
  );
}

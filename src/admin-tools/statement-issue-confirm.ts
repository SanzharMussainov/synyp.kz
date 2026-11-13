// Trusted administrative path for issuing statements (migration 202611130004). Used by
// scripts/finance-admin.ts on the administrator's machine and by tests; it is not
// imported by the public application.
//
// Unlike the other decisions the lines are calculated HERE, with the project's own
// calculation(), from the ledger read through the synyp_finance_admin connection. The
// database then checks every line against its own calculation, stores the snapshot and
// returns the canonical text that is displayed, hashed and confirmed with a TOTP code.
import type pg from "pg";
import { PrismaClient } from "../generated/prisma/client";
import { SerialPrismaPg } from "../lib/serial-pg";
import { calculation } from "../modules/finance/statement-calculation";
import { snapshotHash, type ConfirmResult } from "./review-confirm";

export type IssueLine = {
  relationshipId: string;
  serviceMonth: string;
  tariff: string;
  netTiyn: string;
  targetTiyn: string;
  previousTiyn: string;
  amountTiyn: string;
  rateBps: number;
  monthLimit: number;
  qualifyingPosition: number | null;
  weekStart: string | null;
  eventIds: string[];
};
export type IssueSnapshot = {
  kind: "STATEMENT_ISSUE";
  requestId: string;
  teacherId: string;
  billingMonth: string;
  totalTiyn: string;
  lines: IssueLine[];
};
export type PendingStatementIssue = {
  requestId: string;
  teacherId: string;
  teacherName: string;
  billingMonth: string;
  snapshotText: string;
  snapshotHash: string;
  snapshot: IssueSnapshot;
  labels: Record<string, string>;
  requestedByEmail: string | null;
  requestedAt: Date;
};
export type RefusedStatementIssue = {
  requestId: string;
  teacherName: string;
  billingMonth: string;
  reason: string;
};

/** A read connection for calculation(); the role can read the ledger and write nothing. */
export function issuePrisma(connectionString: string) {
  return new PrismaClient({
    adapter: new SerialPrismaPg({ connectionString }),
    log: [],
  });
}

const codeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
// Key order does not matter to the database (jsonb); it must not matter here either.
const canonical = (value: unknown): string =>
  Array.isArray(value)
    ? "[" + value.map(canonical).join(",") + "]"
    : value && typeof value === "object"
      ? "{" +
        Object.entries(value)
          .sort(([a], [b]) => codeUnits(a, b))
          .map(([k, v]) => JSON.stringify(k) + ":" + canonical(v))
          .join(",") +
        "}"
      : JSON.stringify(value);

/** The statement the project's calculation() would issue for this request now. */
export async function statementIssueSnapshot(
  prisma: PrismaClient,
  request: { requestId: string; teacherId: string; billingMonth: string },
): Promise<IssueSnapshot> {
  const calc = await prisma.$transaction(
    (tx) => calculation(tx, request.teacherId),
    { isolationLevel: "RepeatableRead", timeout: 30000 },
  );
  if (calc.events.some((e) => !e.review))
    throw new Error("Есть непроверенные декларации преподавателя.");
  const lines = calc.lines
    .filter((l) => l.amountTiyn !== 0n)
    .map((l): IssueLine => {
      const tariff = calc.terms.find((t) => t.id === l.relationshipId)!.tariff;
      return {
        relationshipId: l.relationshipId,
        serviceMonth: l.serviceMonth,
        tariff,
        netTiyn: String(l.netTiyn),
        targetTiyn: String(l.targetTiyn),
        previousTiyn: String(l.previousTiyn),
        amountTiyn: String(l.amountTiyn),
        rateBps: l.rateBps,
        monthLimit: l.monthLimit,
        qualifyingPosition: l.qualifyingPosition,
        weekStart:
          tariff === "ONE_WEEK_LESSON_VALUE"
            ? (calc.weeklyEstimates.get(l.relationshipId)?.start ?? null)
            : null,
        eventIds: [...l.eventIds].sort(codeUnits),
      };
    })
    .sort(
      (a, b) =>
        codeUnits(a.relationshipId, b.relationshipId) ||
        codeUnits(a.serviceMonth, b.serviceMonth),
    );
  if (!lines.length) throw new Error("Нет новых начислений или корректировок.");
  return {
    kind: "STATEMENT_ISSUE",
    requestId: request.requestId,
    teacherId: request.teacherId,
    billingMonth: request.billingMonth,
    totalTiyn: String(lines.reduce((s, l) => s + BigInt(l.amountTiyn), 0n)),
    lines,
  };
}

type PendingRow = {
  request_id: string;
  teacher_id: string;
  teacher_name: string;
  billing_month: string;
  snapshot_text: string | null;
  snapshot_hash: string | null;
  labels: Record<string, string>;
  requested_by_email: string | null;
  requested_at: Date;
};
const pendingRows = async (client: pg.Client) =>
  (
    await client.query<PendingRow>(
      "SELECT * FROM synyp_admin.pending_statement_issue_requests()",
    )
  ).rows;

/**
 * Calculates every requested statement, lets the database check and store it, and
 * returns what the database stored. A request the database refuses (stale request,
 * unreviewed declaration, a line that differs from the ledger) is reported, not shown
 * for confirmation.
 */
export async function prepareStatementIssues(
  client: pg.Client,
  prisma: PrismaClient,
  build: typeof statementIssueSnapshot = statementIssueSnapshot,
): Promise<{
  ready: PendingStatementIssue[];
  refused: RefusedStatementIssue[];
}> {
  const own = new Map<string, { snapshot: IssueSnapshot; hash: string }>();
  const refused: RefusedStatementIssue[] = [];
  for (const r of await pendingRows(client)) {
    try {
      const snapshot = await build(prisma, {
        requestId: r.request_id,
        teacherId: r.teacher_id,
        billingMonth: r.billing_month,
      });
      const hash = (
        await client.query<{ h: string }>(
          "SELECT synyp_admin.prepare_statement_issue($1, $2::jsonb) AS h",
          [r.request_id, JSON.stringify(snapshot)],
        )
      ).rows[0]!.h;
      own.set(r.request_id, { snapshot, hash });
    } catch (error) {
      refused.push({
        requestId: r.request_id,
        teacherName: r.teacher_name,
        billingMonth: r.billing_month,
        reason: error instanceof Error ? error.message : "Расчёт не выполнен.",
      });
    }
  }
  const ready: PendingStatementIssue[] = [];
  for (const r of await pendingRows(client)) {
    const mine = own.get(r.request_id);
    if (!mine) continue;
    // The hash is computed here from the text that is displayed, and that text must be
    // exactly the statement calculated above.
    if (
      !r.snapshot_text ||
      snapshotHash(r.snapshot_text) !== r.snapshot_hash ||
      r.snapshot_hash !== mine.hash ||
      canonical(JSON.parse(r.snapshot_text)) !== canonical(mine.snapshot)
    )
      throw new Error(
        `Снимок запроса ${r.request_id} не совпадает с расчётом.`,
      );
    ready.push({
      requestId: r.request_id,
      teacherId: r.teacher_id,
      teacherName: r.teacher_name,
      billingMonth: r.billing_month,
      snapshotText: r.snapshot_text,
      snapshotHash: r.snapshot_hash,
      snapshot: mine.snapshot,
      labels: r.labels ?? {},
      requestedByEmail: r.requested_by_email,
      requestedAt: r.requested_at,
    });
  }
  return { ready, refused };
}

export function describeStatementIssue(r: PendingStatementIssue) {
  const tenge = (v: string) => {
    const n = BigInt(v),
      abs = n < 0n ? -n : n;
    return `${n < 0n ? "-" : ""}${abs / 100n}.${String(abs % 100n).padStart(2, "0")} ₸`;
  };
  const s = r.snapshot;
  return [
    `ВЫПУСТИТЬ ВЕДОМОСТЬ за ${s.billingMonth}: ${tenge(s.totalTiyn)}`,
    `  преподаватель ${JSON.stringify(r.teacherName)} · ${s.teacherId}`,
    ...s.lines.flatMap((l) => [
      `  строка ${l.serviceMonth} · связь ${l.relationshipId} · родитель ${JSON.stringify(r.labels[l.relationshipId] ?? "—")}`,
      `    ${
        l.tariff === "ONE_WEEK_LESSON_VALUE"
          ? "комиссия первой недели с " + l.weekStart
          : `исторический тариф ${l.rateBps / 100}% · месяц ${l.qualifyingPosition ?? "—"} / ${l.monthLimit}`
      } · источников ${l.eventIds.length}`,
      `    нетто ${tenge(l.netTiyn)} · комиссия ${tenge(l.targetTiyn)} · ранее выставлено ${tenge(l.previousTiyn)} · к выставлению ${tenge(l.amountTiyn)}`,
    ]),
    BigInt(s.totalTiyn) < 0n
      ? `  отрицательная ведомость: преподавателю будет записан кредит ${tenge(String(-BigInt(s.totalTiyn)))}`
      : "",
    `  запрос ${r.requestId} от ${JSON.stringify(r.requestedByEmail)} · снимок ${r.snapshotHash}`,
    // Every field bound to the decision; JSON escaping keeps terminal controls out.
    JSON.stringify(JSON.parse(r.snapshotText), null, 2),
  ]
    .filter(Boolean)
    .join("\n");
}

/** Issues exactly the displayed statements; the database re-checks every line. */
export async function confirmStatementIssues(
  client: pg.Client,
  input: {
    actorEmail: string;
    code: string;
    issues: Pick<PendingStatementIssue, "requestId" | "snapshotHash">[];
  },
): Promise<ConfirmResult> {
  const items = input.issues.map((r) => ({
    requestId: r.requestId,
    snapshotHash: r.snapshotHash,
  }));
  const result = (
    await client.query<{ r: string }>(
      "SELECT synyp_admin.confirm_statement_issues($1, $2, $3::jsonb) AS r",
      [input.actorEmail, input.code, JSON.stringify(items)],
    )
  ).rows[0]!.r;
  if (result === "DENIED" || result === "LOCKED") return { status: result };
  return { status: "CONFIRMED", batchId: result };
}

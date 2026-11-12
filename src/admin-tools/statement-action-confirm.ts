// Trusted administrative path for statement actions: closing a dispute and cancelling
// a statement (migration 202611130002). Used by scripts/finance-admin.ts on the
// administrator's machine and by tests; it is not imported by the public application.
import type pg from "pg";
import { snapshotHash, type ConfirmResult } from "./review-confirm";

export type PendingStatementAction = {
  requestId: string;
  snapshotText: string;
  snapshotHash: string;
  snapshot: Record<string, unknown>;
  requestedByEmail: string | null;
  requestedAt: Date;
};

export async function listPendingStatementActions(
  client: pg.Client,
): Promise<PendingStatementAction[]> {
  const rows = (
    await client.query<{
      request_id: string;
      snapshot_text: string;
      snapshot_hash: string;
      requested_by_email: string | null;
      requested_at: Date;
    }>("SELECT * FROM synyp_admin.pending_statement_action_requests()")
  ).rows;
  return rows.map((r) => {
    // The hash is computed here from the text that is displayed, not taken on trust.
    const local = snapshotHash(r.snapshot_text);
    if (local !== r.snapshot_hash)
      throw new Error(`Снимок запроса ${r.request_id} не совпадает с хешем.`);
    return {
      requestId: r.request_id,
      snapshotText: r.snapshot_text,
      snapshotHash: local,
      snapshot: JSON.parse(r.snapshot_text) as Record<string, unknown>,
      requestedByEmail: r.requested_by_email,
      requestedAt: r.requested_at,
    };
  });
}

export function describeStatementAction(r: PendingStatementAction) {
  const s = r.snapshot as Record<string, string | number | boolean | null>;
  const tenge = (v: unknown) => {
    if (v == null) return "—";
    const n = BigInt(String(v)),
      abs = n < 0n ? -n : n;
    return `${n < 0n ? "-" : ""}${abs / 100n}.${String(abs % 100n).padStart(2, "0")} ₸`;
  };
  return [
    s.action === "CANCEL"
      ? `ОТМЕНИТЬ ВЕДОМОСТЬ ${s.billingMonth} на ${tenge(s.statementAmountTiyn)} (${s.reason})`
      : `ЗАКРЫТЬ СПОР по ведомости ${s.billingMonth} на ${tenge(s.statementAmountTiyn)}`,
    `  преподаватель ${JSON.stringify(s.teacherName)} · строк ${s.lineCount} · зачтено ${tenge(s.paidTiyn)}`,
    s.action === "CANCEL"
      ? `  компенсация строк ${tenge(s.compensationTiyn)} · снятие кредита ведомости ${tenge(s.creditReversalTiyn)} · возврат в кредит ${tenge(s.refundCreditTiyn)}`
      : "",
    `  запрос ${r.requestId} от ${JSON.stringify(r.requestedByEmail)} · снимок ${r.snapshotHash}`,
    // Every field bound to the decision; JSON escaping keeps terminal controls out.
    JSON.stringify(r.snapshot, null, 2),
  ]
    .filter(Boolean)
    .join("\n");
}

/** Decides exactly the displayed requests; the database re-checks every snapshot. */
export async function confirmStatementActions(
  client: pg.Client,
  input: {
    actorEmail: string;
    code: string;
    actions: PendingStatementAction[];
  },
): Promise<ConfirmResult> {
  const items = input.actions.map((r) => ({
    requestId: r.requestId,
    snapshotHash: r.snapshotHash,
  }));
  const result = (
    await client.query<{ r: string }>(
      "SELECT synyp_admin.confirm_statement_actions($1, $2, $3::jsonb) AS r",
      [input.actorEmail, input.code, JSON.stringify(items)],
    )
  ).rows[0]!.r;
  if (result === "DENIED" || result === "LOCKED") return { status: result };
  return { status: "CONFIRMED", batchId: result };
}

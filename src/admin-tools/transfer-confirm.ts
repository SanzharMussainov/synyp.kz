// Trusted administrative path for bank receipt decisions (migration 202611130001).
// Used by scripts/finance-admin.ts on the administrator's machine and by tests; it is
// not imported by the public application. The connection must be the
// synyp_finance_admin role (or an isolated test database).
import type pg from "pg";
import { paymentCode } from "../modules/finance/payment-code";
import { snapshotHash, type ConfirmResult } from "./review-confirm";

export type PendingTransfer = {
  requestId: string;
  snapshotText: string;
  snapshotHash: string;
  snapshot: Record<string, unknown>;
  requestedByEmail: string | null;
  requestedAt: Date;
};

export async function listPendingTransfers(
  client: pg.Client,
): Promise<PendingTransfer[]> {
  const rows = (
    await client.query<{
      request_id: string;
      snapshot_text: string;
      snapshot_hash: string;
      requested_by_email: string | null;
      requested_at: Date;
    }>("SELECT * FROM synyp_admin.pending_transfer_requests()")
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

export function describeTransfer(r: PendingTransfer) {
  const s = r.snapshot as Record<string, string | boolean | null>;
  const tenge = (v: unknown) => {
    if (v == null) return "—";
    const n = BigInt(String(v)),
      abs = n < 0n ? -n : n;
    return `${n < 0n ? "-" : ""}${abs / 100n}.${String(abs % 100n).padStart(2, "0")} ₸`;
  };
  return [
    s.decision === "APPROVED"
      ? `ПОДТВЕРДИТЬ ПОСТУПЛЕНИЕ ${tenge(s.amountTiyn)}, банковский идентификатор ${JSON.stringify(s.bankReference)}`
      : `ОТКЛОНИТЬ сообщение о переводе ${tenge(s.amountTiyn)} (${s.reason})`,
    `  преподаватель ${JSON.stringify(s.teacherName)} · дата перевода ${JSON.stringify(s.paymentDate)}`,
    `  ведомость ${s.billingMonth}, код ${paymentCode(String(s.statementId))}, на ${tenge(s.statementAmountTiyn)}${s.statementCancelled ? " · ОТМЕНЕНА" : ""}`,
    s.decision === "APPROVED"
      ? `  преподавателю будет зачтено ${tenge(s.creditTiyn)}; сверьте сумму и идентификатор с банковской выпиской`
      : "",
    `  запрос ${r.requestId} от ${JSON.stringify(r.requestedByEmail)} · снимок ${r.snapshotHash}`,
    // Every field bound to the decision; JSON escaping keeps terminal controls out.
    JSON.stringify(r.snapshot, null, 2),
  ]
    .filter(Boolean)
    .join("\n");
}

/** Decides exactly the displayed requests; the database re-checks every snapshot. */
export async function confirmTransfers(
  client: pg.Client,
  input: { actorEmail: string; code: string; transfers: PendingTransfer[] },
): Promise<ConfirmResult> {
  const items = input.transfers.map((r) => ({
    requestId: r.requestId,
    snapshotHash: r.snapshotHash,
  }));
  const result = (
    await client.query<{ r: string }>(
      "SELECT synyp_admin.confirm_transfers($1, $2, $3::jsonb) AS r",
      [input.actorEmail, input.code, JSON.stringify(items)],
    )
  ).rows[0]!.r;
  if (result === "DENIED" || result === "LOCKED") return { status: result };
  return { status: "CONFIRMED", batchId: result };
}

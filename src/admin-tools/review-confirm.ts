// Trusted administrative path for declaration decisions (migration 202611110001).
// Used by scripts/finance-admin.ts on the administrator's machine and by tests; it is
// not imported by the public application. The connection must be the
// synyp_finance_admin role (or an isolated test database).
import { createHash } from "node:crypto";
import type pg from "pg";

export type PendingReview = {
  requestId: string;
  snapshotText: string;
  snapshotHash: string;
  snapshot: Record<string, unknown>;
  requestedByEmail: string | null;
  requestedAt: Date;
};

/** SHA-256 of the exact canonical text returned by the database. */
export const snapshotHash = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");

export async function listPendingReviews(
  client: pg.Client,
): Promise<PendingReview[]> {
  const rows = (
    await client.query<{
      request_id: string;
      snapshot_text: string;
      snapshot_hash: string;
      requested_by_email: string | null;
      requested_at: Date;
    }>("SELECT * FROM synyp_admin.pending_review_requests()")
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

export function describeReview(r: PendingReview) {
  const s = r.snapshot as Record<string, string | boolean | null>;
  const tenge = (v: unknown) => {
    if (v == null) return "—";
    const n = BigInt(String(v)),
      abs = n < 0n ? -n : n;
    return `${n < 0n ? "-" : ""}${abs / 100n}.${String(abs % 100n).padStart(2, "0")} ₸`;
  };
  return [
    `${s.decision === "APPROVED" ? "ОДОБРИТЬ" : "ОТКЛОНИТЬ (" + s.reason + ")"} ${s.eventKind === "REFUND" ? "возврат" : "оплату"} ${tenge(s.amountTiyn)}`,
    `  преподаватель ${JSON.stringify(s.teacherName)} · месяц ${s.serviceMonth}` +
      (s.lessonDate
        ? ` · занятие ${s.lessonDate} (${s.lessonConducted ? "проведено" : "отменено"}, цена ${tenge(s.lessonPriceTiyn)})`
        : ""),
    s.originalEventId
      ? `  исходная оплата ${tenge(s.originalAmountTiyn)}, уже одобрено возвратов ${tenge(s.approvedRefundsBeforeTiyn)}`
      : "",
    s.decision === "REJECTED" ? `  сторно ${tenge(s.reversalTiyn)}` : "",
    `  запрос ${r.requestId} от ${JSON.stringify(r.requestedByEmail)} · снимок ${r.snapshotHash}`,
    // Display every field bound to the decision, including full identifiers.
    // JSON escaping prevents declaration text from emitting terminal controls.
    JSON.stringify(r.snapshot, null, 2),
  ]
    .filter(Boolean)
    .join("\n");
}

export type ConfirmResult =
  { status: "CONFIRMED"; batchId: string } | { status: "DENIED" | "LOCKED" };

/** Decides exactly the displayed requests; the database re-checks every snapshot. */
export async function confirmReviews(
  client: pg.Client,
  input: { actorEmail: string; code: string; reviews: PendingReview[] },
): Promise<ConfirmResult> {
  const items = input.reviews.map((r) => ({
    requestId: r.requestId,
    snapshotHash: r.snapshotHash,
  }));
  const result = (
    await client.query<{ r: string }>(
      "SELECT synyp_admin.confirm_reviews($1, $2, $3::jsonb) AS r",
      [input.actorEmail, input.code, JSON.stringify(items)],
    )
  ).rows[0]!.r;
  if (result === "DENIED" || result === "LOCKED") return { status: result };
  return { status: "CONFIRMED", batchId: result };
}

// Trusted administrative path for decisions on moving the first commission week
// (migration 202611130003). Used by scripts/finance-admin.ts on the
// administrator's machine and by tests; it is not imported by the public application.
import type pg from "pg";
import { snapshotHash, type ConfirmResult } from "./review-confirm";

export type PendingWeekRevision = {
  requestId: string;
  snapshotText: string;
  snapshotHash: string;
  snapshot: Record<string, unknown>;
  requestedByEmail: string | null;
  requestedAt: Date;
};

export async function listPendingWeekRevisions(
  client: pg.Client,
): Promise<PendingWeekRevision[]> {
  const rows = (
    await client.query<{
      request_id: string;
      snapshot_text: string;
      snapshot_hash: string;
      requested_by_email: string | null;
      requested_at: Date;
    }>("SELECT * FROM synyp_admin.pending_week_revision_requests()")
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

export function describeWeekRevision(r: PendingWeekRevision) {
  const s = r.snapshot as Record<string, string | number | boolean | null>;
  const tenge = (v: unknown) => {
    if (v == null) return "—";
    const n = BigInt(String(v)),
      abs = n < 0n ? -n : n;
    return `${n < 0n ? "-" : ""}${abs / 100n}.${String(abs % 100n).padStart(2, "0")} ₸`;
  };
  const lessons = (r.snapshot.lessons ?? []) as {
    date: string;
    netTiyn: string;
    previousWeek: boolean;
    proposedWeek: boolean;
  }[];
  return [
    `${s.decision === "APPROVED" ? "ОДОБРИТЬ" : "ОТКЛОНИТЬ (" + s.reason + ")"} ПЕРЕСМОТР ПЕРВОЙ НЕДЕЛИ №${s.sequence}`,
    `  преподаватель ${JSON.stringify(s.teacherName)} · связь ${s.relationshipId}`,
    `  действует ${s.previousStart} — ${s.previousEnd}: ${tenge(s.previousTargetTiyn)}`,
    `  предлагается ${s.proposedStart} — ${s.proposedEnd}: ${tenge(s.proposedTargetTiyn)} (изменение ${tenge(s.differenceTiyn)})`,
    `  уже выставлено ${tenge(s.billedBeforeTiyn)}` +
      (s.decision === "APPROVED"
        ? ` · строка следующей ведомости ${tenge(s.nextLineTiyn)}`
        : ""),
    ...lessons.map(
      (l) =>
        `    занятие ${l.date}: ${tenge(l.netTiyn)} · ${
          l.previousWeek && l.proposedWeek
            ? "в обоих периодах"
            : l.proposedWeek
              ? "входит в новый период"
              : "выходит из периода"
        }`,
    ),
    `  запрос ${r.requestId} от ${JSON.stringify(r.requestedByEmail)} · снимок ${r.snapshotHash}`,
    // Every field bound to the decision; JSON escaping keeps terminal controls out.
    JSON.stringify(r.snapshot, null, 2),
  ]
    .filter(Boolean)
    .join("\n");
}

/** Decides exactly the displayed requests; the database re-checks every snapshot. */
export async function confirmWeekRevisions(
  client: pg.Client,
  input: {
    actorEmail: string;
    code: string;
    revisions: PendingWeekRevision[];
  },
): Promise<ConfirmResult> {
  const items = input.revisions.map((r) => ({
    requestId: r.requestId,
    snapshotHash: r.snapshotHash,
  }));
  const result = (
    await client.query<{ r: string }>(
      "SELECT synyp_admin.confirm_week_revisions($1, $2, $3::jsonb) AS r",
      [input.actorEmail, input.code, JSON.stringify(items)],
    )
  ).rows[0]!.r;
  if (result === "DENIED" || result === "LOCKED") return { status: result };
  return { status: "CONFIRMED", batchId: result };
}

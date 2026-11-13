// One confirmation for all pending decision kinds (migration 202611130005). Used by
// scripts/finance-admin.ts ("all") on the administrator's machine and by tests; it is
// not imported by the public application.
//
// Every request is displayed with the snapshot of its own kind, and one fresh TOTP code
// confirms exactly the displayed requests: synyp_admin.confirm_all() spends one step
// and calls the confirm_* function of each kind, which re-checks every snapshot. Any
// refusal rolls the whole batch back.
import type pg from "pg";
import type { PrismaClient } from "../generated/prisma/client";
import {
  describeReview,
  listPendingReviews,
  type ConfirmResult,
  type PendingReview,
} from "./review-confirm";
import { describeTransfer, listPendingTransfers } from "./transfer-confirm";
import {
  describeStatementAction,
  listPendingStatementActions,
} from "./statement-action-confirm";
import {
  describeWeekRevision,
  listPendingWeekRevisions,
} from "./week-revision-confirm";
import {
  describeStatementIssue,
  prepareStatementIssues,
  type PendingStatementIssue,
  type RefusedStatementIssue,
} from "./statement-issue-confirm";

export type CombinedKind =
  "reviews" | "transfers" | "actions" | "revisions" | "issues";
export type CombinedItem =
  | { kind: Exclude<CombinedKind, "issues">; pending: PendingReview }
  | { kind: "issues"; pending: PendingStatementIssue };
export type DeferredStatementIssue = {
  requestId: string;
  teacherName: string;
  billingMonth: string;
};

const teacherOf = (p: PendingReview) =>
  typeof p.snapshot.teacherId === "string" ? p.snapshot.teacherId : null;

/**
 * Everything waiting for a decision, in the order the database confirms it. A requested
 * statement of a teacher who also has a pending declaration, statement action or week
 * revision is deferred: those decisions change its lines, so it is shown after them.
 */
export async function listAllPending(
  client: pg.Client,
  prisma: PrismaClient,
): Promise<{
  items: CombinedItem[];
  refused: RefusedStatementIssue[];
  deferred: DeferredStatementIssue[];
}> {
  const reviews = await listPendingReviews(client);
  const transfers = await listPendingTransfers(client);
  const actions = await listPendingStatementActions(client);
  const revisions = await listPendingWeekRevisions(client);
  const busy = new Set(
    [...reviews, ...actions, ...revisions].map(teacherOf).filter(Boolean),
  );
  const { ready, refused } = await prepareStatementIssues(client, prisma);
  const deferred = ready
    .filter((r) => busy.has(r.teacherId))
    .map((r) => ({
      requestId: r.requestId,
      teacherName: r.teacherName,
      billingMonth: r.billingMonth,
    }));
  return {
    items: [
      ...reviews.map((pending) => ({ kind: "reviews" as const, pending })),
      ...transfers.map((pending) => ({ kind: "transfers" as const, pending })),
      ...actions.map((pending) => ({ kind: "actions" as const, pending })),
      ...revisions.map((pending) => ({ kind: "revisions" as const, pending })),
      ...ready
        .filter((r) => !busy.has(r.teacherId))
        .map((pending) => ({ kind: "issues" as const, pending })),
    ],
    refused,
    deferred,
  };
}

export function describeCombined(item: CombinedItem) {
  switch (item.kind) {
    case "reviews":
      return describeReview(item.pending);
    case "transfers":
      return describeTransfer(item.pending);
    case "actions":
      return describeStatementAction(item.pending);
    case "revisions":
      return describeWeekRevision(item.pending);
    case "issues":
      return describeStatementIssue(item.pending);
  }
}

/** Confirms exactly the displayed requests of all kinds with one TOTP code. */
export async function confirmAll(
  client: pg.Client,
  input: { actorEmail: string; code: string; items: CombinedItem[] },
): Promise<ConfirmResult> {
  const grouped: Record<string, { requestId: string; snapshotHash: string }[]> =
    {};
  for (const i of input.items)
    (grouped[i.kind] ??= []).push({
      requestId: i.pending.requestId,
      snapshotHash: i.pending.snapshotHash,
    });
  const result = (
    await client.query<{ r: string }>(
      "SELECT synyp_admin.confirm_all($1, $2, $3::jsonb) AS r",
      [input.actorEmail, input.code, JSON.stringify(grouped)],
    )
  ).rows[0]!.r;
  if (result === "DENIED" || result === "LOCKED") return { status: result };
  return { status: "CONFIRMED", batchId: result };
}

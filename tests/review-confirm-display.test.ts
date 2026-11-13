import { expect, it, vi } from "vitest";
import type pg from "pg";
import {
  confirmReviews,
  describeReview,
  listPendingReviews,
  snapshotHash,
} from "../src/admin-tools/review-confirm";
import {
  describeStatementIssue,
  type IssueSnapshot,
} from "../src/admin-tools/statement-issue-confirm";

it("finance displays all snapshot fields and escapes terminal control characters", () => {
  const snapshot = {
    decision: "APPROVED",
    eventKind: "PAYMENT",
    amountTiyn: "900000",
    teacherId: "teacher-full-id",
    teacherName: "synthetic\u001b[2J",
    relationshipId: "relationship-full-id",
    eventId: "event-full-id",
    reasonDeclared: "synthetic\u001b[2J",
  };
  const text = JSON.stringify(snapshot);
  const display = describeReview({
    requestId: "request-full-id",
    snapshotText: text,
    snapshotHash: snapshotHash(text),
    snapshot,
    requestedByEmail: "admin@example.test",
    requestedAt: new Date(0),
  });
  expect(display).toContain(JSON.stringify(snapshot, null, 2));
  expect(display).not.toContain("\u001b");
  expect(display).toContain("9000.00 ₸");
});

it("confirmation uses exactly the requests read before a new pending request appears", async () => {
  const text = JSON.stringify({
    eventId: "synthetic-original",
    amountTiyn: "900000",
  });
  const row = {
    request_id: "synthetic-request",
    snapshot_text: text,
    snapshot_hash: snapshotHash(text),
    requested_by_email: "admin@example.test",
    requested_at: new Date(0),
  };
  const rows = [row];
  const query = vi
    .fn()
    .mockResolvedValueOnce({ rows })
    .mockResolvedValueOnce({ rows: [{ r: "synthetic-batch" }] });
  const client = { query } as unknown as pg.Client;
  const shown = await listPendingReviews(client);
  rows.push({ ...row, request_id: "synthetic-added-later" });
  await confirmReviews(client, {
    actorEmail: "admin@example.test",
    code: "invalid-test-code",
    reviews: shown,
  });
  expect(query.mock.calls[1]![1][2]).toBe(
    JSON.stringify([
      { requestId: row.request_id, snapshotHash: row.snapshot_hash },
    ]),
  );
});

it("statement issue display shows every line, the credit of a negative statement and escapes terminal control characters", () => {
  const line = {
    relationshipId: "relationship-full-id",
    serviceMonth: "2026-01",
    tariff: "ONE_WEEK_LESSON_VALUE",
    netTiyn: "750000",
    targetTiyn: "750000",
    previousTiyn: "900000",
    amountTiyn: "-150000",
    rateBps: 0,
    monthLimit: 1,
    qualifyingPosition: null,
    weekStart: "2026-01-08",
    eventIds: ["event-a", "event-b"],
  };
  const snapshot: IssueSnapshot = {
    kind: "STATEMENT_ISSUE",
    requestId: "request-full-id",
    teacherId: "teacher-full-id",
    billingMonth: "2027-03",
    totalTiyn: "-150000",
    lines: [line],
  };
  const text = JSON.stringify(snapshot);
  const display = describeStatementIssue({
    requestId: snapshot.requestId,
    teacherId: snapshot.teacherId,
    teacherName: "synthetic\u001b[2J",
    billingMonth: snapshot.billingMonth,
    snapshotText: text,
    snapshotHash: snapshotHash(text),
    snapshot,
    labels: { [line.relationshipId]: "parent\u001b[2J" },
    requestedByEmail: "admin@example.test",
    requestedAt: new Date(0),
  });
  expect(display).toContain(JSON.stringify(snapshot, null, 2));
  expect(display).not.toContain("\u001b");
  expect(display).toContain("ВЫПУСТИТЬ ВЕДОМОСТЬ за 2027-03: -1500.00 ₸");
  expect(display).toContain("комиссия первой недели с 2026-01-08");
  expect(display).toContain("ранее выставлено 9000.00 ₸");
  expect(display).toContain("кредит 1500.00 ₸");
  expect(display).toContain("источников 2");
});

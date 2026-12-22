import { enrollTestAdmin } from "./mfa-helper";
import {
  confirmPendingReviews,
  confirmPendingStatementActions,
  confirmPendingStatementIssues,
  confirmPendingTransfers,
  confirmPendingWeekRevisions,
  financeAdminClient,
  freshConfirmer,
  usableStep,
  type Confirmer,
} from "./review-confirm-helper";
import {
  confirmReviews,
  listPendingReviews,
} from "@/admin-tools/review-confirm";
import {
  confirmTransfers,
  listPendingTransfers,
} from "@/admin-tools/transfer-confirm";
import {
  confirmStatementActions,
  listPendingStatementActions,
} from "@/admin-tools/statement-action-confirm";
import {
  confirmWeekRevisions,
  listPendingWeekRevisions,
} from "@/admin-tools/week-revision-confirm";
import {
  confirmStatementIssues,
  issuePrisma,
  prepareStatementIssues,
  statementIssueSnapshot,
  type IssueSnapshot,
} from "@/admin-tools/statement-issue-confirm";
import { localLessonDate } from "@/modules/finance/weekly-calculation";
import { confirmAll, listAllPending } from "@/admin-tools/combined-confirm";
import { totp } from "@/modules/auth/totp";
import { beforeAll, beforeEach, afterAll, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "./fixture-db";
import { createCatalogFixture } from "../scripts/catalog-fixture";
import { hashPassword } from "@/modules/auth/password";
import { handleAuth } from "@/modules/auth/http";
import { applicationCommand } from "@/modules/applications/service";
import {
  financeCommand,
  financeData,
  findStatement,
} from "@/modules/finance/service";
import { exportStatement, handleFinance } from "@/modules/finance/http";
import { parseMoney, calculate, money } from "@/modules/finance/calculation";
// Imported with the file, not inside a test: loading a module on demand is counted
// against the test timeout (PRIV-ERASE timed out on it on Windows, 17 November 2026).
import { eraseAccount } from "@/admin-tools/erase-personal-data";
import { paymentCode, paymentPurpose } from "@/modules/finance/payment-code";
import { GET as healthRoute } from "@/app/api/health/route";

if (
  process.env.RUN_DB_TESTS !== "1" ||
  new URL(process.env.DATABASE_URL!).pathname !== "/synyp_test" ||
  new URL(process.env.DATABASE_URL!).port !== "5434"
)
  throw new Error("Only isolated test DB");
const origin = "http://127.0.0.1:3000",
  password = "Synthetic-finance-only-2026";
let hashed = "",
  teacherId = "",
  enrollmentId = "",
  applicationId = "",
  groupId = "",
  revisionId = "";
let adminConfirmer: Confirmer = { email: "", secret: "" },
  adminRecovery: string[] = [];
let teacher = new Headers(),
  admin = new Headers(),
  parent = new Headers(),
  outsider = new Headers();
beforeAll(async () => {
  hashed = await hashPassword(password);
});
async function login(id: string, email: string) {
  await db.account.create({
    data: {
      userId: id,
      accountId: id,
      providerId: "credential",
      password: hashed,
    },
  });
  const r = await handleAuth(
    new Request(origin + "/api/auth/login", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    }),
    "login",
  );
  expect(r.status).toBe(200);
  return new Headers({
    Cookie: r.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; "),
  });
}
async function enroll() {
  const a = await applicationCommand(parent, {
    action: "apply",
    groupId,
    revisionId,
    requestId: randomUUID(),
    educationLevelId: "",
    contactConsent: true,
  });
  await applicationCommand(teacher, {
    action: "approve",
    id: a.id,
    version: 0,
  });
  applicationId = a.id;
  enrollmentId = (
    await db.enrollment.findUniqueOrThrow({ where: { applicationId: a.id } })
  ).id;
}
beforeEach(async () => {
  await db.$executeRawUnsafe(
    'TRUNCATE "OutboxMessage","User","Category","City","EducationLevel","ExamType","RateLimitBucket","AuditEvent" CASCADE',
  );
  process.env.CATALOG_DEMO_MODE = "false";
  await db.commissionPolicy.update({
    where: { key: "default" },
    data: { rateBps: 1000, qualifyingMonthLimit: 3 },
  });
  teacherId = (await createCatalogFixture()).teacherId;
  await db.group.updateMany({ data: { isDemo: false } });
  await db.teacherProfile.updateMany({ data: { isDemo: false } });
  teacher = await login(teacherId, "catalog-fixture@example.test");
  for (const role of ["ADMIN", "PARENT", "TEACHER"] as const) {
    const email = `finance-${role.toLowerCase()}@example.test`;
    const u = await db.user.create({
      data: {
        email,
        name: "Synthetic adult",
        phone: "+77000000001",
        emailVerified: true,
        role,
      },
    });
    const h = await login(u.id, email);
    if (role === "ADMIN") {
      admin = h;
      const enrolled = await enrollTestAdmin(h);
      adminConfirmer = { email, secret: enrolled.secret };
      adminRecovery = enrolled.codes;
    } else if (role === "PARENT") parent = h;
    else outsider = h;
  }
  const g = await db.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-2" },
  });
  groupId = g.id;
  revisionId = g.publishedRevisionId!;
  // Existing relationships keep the historical policy when the weekly tariff is introduced.
  const historicalParent = await db.user.findUniqueOrThrow({
    where: { email: "finance-parent@example.test" },
  });
  await db.parentGroupRelationship.create({
    data: {
      parentId: historicalParent.id,
      groupId,
      tariff: "LEGACY_THREE_MONTH_PERCENT",
    },
  });
  await enroll();
});
afterAll(async () => {
  await db.$disconnect();
});
const cmd = (h: Headers, c: Record<string, unknown>) =>
  financeCommand(h, { requestId: randomUUID(), ...c });
const declare = (serviceMonth = "2026-01", amountKzt = "10000") =>
  cmd(teacher, {
    action: "declare",
    enrollmentId,
    serviceMonth,
    amountKzt,
    reason: "PAYMENT_RECEIVED",
  });
// The admin panel only requests a decision; the trusted administrative path confirms
// it with a TOTP code (migration 202611110001, tests/review-confirm-helper.ts).
const review = async (eventId: string, decision = "APPROVED") => {
  const requested = await cmd(admin, {
    action: "review",
    eventId,
    decision,
    reason: decision === "APPROVED" ? "VERIFIED" : "NOT_CONFIRMED",
  });
  await confirmPendingReviews();
  return requested;
};
async function payment(month = "2026-01", amount = "10000") {
  const p = await declare(month, amount);
  await review(p.id);
  return p.id;
}
// The admin panel only requests a statement; the trusted path calculates, checks and
// issues it with a TOTP code (migration 202611130004, tests/review-confirm-helper.ts).
const requestIssue = (billingMonth = "2026-11", h = admin) =>
  cmd(h, { action: "issue", teacherId, billingMonth });
const issue = async (billingMonth = "2026-11") => {
  await requestIssue(billingMonth);
  await confirmPendingStatementIssues();
  return db.financeStatement.findUniqueOrThrow({
    where: { teacherId_billingMonth: { teacherId, billingMonth } },
    select: { id: true },
  });
};
async function data() {
  const d = await financeData(teacher);
  if (d.kind !== "finance") throw new Error("finance expected");
  return d;
}
async function refund(originalId: string, amountKzt: string) {
  const r = await cmd(teacher, {
    action: "refund",
    originalId,
    amountKzt,
    reason: "REFUND_TO_PARENT",
  });
  await review(r.id);
  return r.id;
}
const transfer = (statementId: string, amountKzt: string) =>
  cmd(teacher, {
    action: "report-transfer",
    statementId,
    amountKzt,
    paymentDate: "2026-11-03",
  });
// The admin panel only requests the receipt decision; the trusted path confirms it
// with a TOTP code (migration 202611130001, tests/review-confirm-helper.ts).
const requestReceipt = (
  transferId: string,
  bankReference = "SYNTHETIC-001",
  h = admin,
) =>
  cmd(h, {
    action: "review-transfer",
    transferId,
    bankReference,
    decision: "APPROVED",
    reason: "BANK_RECEIPT",
  });
const confirm = async (transferId: string, bankReference = "SYNTHETIC-001") => {
  const requested = await requestReceipt(transferId, bankReference);
  await confirmPendingTransfers();
  return requested;
};
// The admin panel only requests RESOLVE and CANCEL; the trusted path confirms them
// with a TOTP code (migration 202611130002, tests/review-confirm-helper.ts).
const requestAction = (
  statementId: string,
  kind: "CANCEL" | "RESOLVE" = "CANCEL",
  h = admin,
) =>
  cmd(h, {
    action: "statement-action",
    statementId,
    kind,
    reason: kind === "CANCEL" ? "WRONG_PERIOD" : "REVIEW_COMPLETED",
  });
const cancel = async (statementId: string) => {
  const requested = await requestAction(statementId);
  await confirmPendingStatementActions();
  return requested;
};

it("FIN-JAN-APR: полный возврат января переносит комиссию на апрель после оплаты трёх ведомостей", async () => {
  let january = "";
  for (const month of ["01", "02", "03", "04"]) {
    const serviceMonth = "2026-" + month;
    const id = await payment(serviceMonth, "25000");
    if (month === "01") january = id;
    if (month === "04") break;
    const bill = await issue(serviceMonth);
    const bank = await cmd(teacher, {
      action: "report-transfer",
      statementId: bill.id,
      amountKzt: "2500",
      paymentDate: serviceMonth + "-28",
    });
    await confirm(bank.id, "SYNTHETIC-MONTH-" + month);
  }
  const before = await data();
  expect(before.statements).toHaveLength(3);
  for (const bill of before.statements) {
    expect(bill).toMatchObject({
      amountTiyn: 250000n,
      paidTiyn: 250000n,
      dueTiyn: 0n,
    });
    expect(bill.lines.map((l) => l.serviceMonth)).toEqual([bill.billingMonth]);
  }
  expect(before.preview.map((l) => l.targetTiyn)).toEqual([
    250000n,
    250000n,
    250000n,
    0n,
  ]);
  await refund(january, "25000");
  const adjustment = await issue("2026-05");
  const after = await data();
  const correction = after.statements[0]!;
  expect(correction).toMatchObject({
    id: adjustment.id,
    amountTiyn: 0n,
    dueTiyn: 0n,
  });
  expect(
    correction.lines.map((l) => [l.serviceMonth, l.amountTiyn]).sort(),
  ).toEqual([
    ["2026-01", -250000n],
    ["2026-04", 250000n],
  ]);
  expect(after.statements.slice(1)).toEqual(before.statements);
  expect(after.statements.reduce((s, b) => s + b.amountTiyn, 0n)).toBe(750000n);
  expect(after.statements.reduce((s, b) => s + b.paidTiyn, 0n)).toBe(750000n);
  expect(after.creditTiyn).toBe(0n);
});

it("точные тиыны и однократное округление частей оплаты", async () => {
  expect(parseMoney("999999999999,99")).toBe(99999999999999n);
  expect(money(-101n)).toBe("−1,01 ₸");
  for (const value of ["1.001", "1e3", "-1", "NaN"])
    expect(() => parseMoney(value)).toThrow();
  await payment("2026-01", "0.03");
  await payment("2026-01", "0.02");
  await issue();
  expect((await data()).statements[0]!.amountTiyn).toBe(1n);
});
it("только первые три положительных месяца, полное сторно освобождает месяц", async () => {
  const first = await payment();
  for (const m of ["02", "03", "04"]) await payment(`2026-${m}`, "20000");
  await issue();
  expect((await data()).statements[0]!.amountTiyn).toBe(500000n);
  await refund(first, "10000");
  await issue("2026-12");
  const d = await data();
  expect(d.statements[0]!.amountTiyn).toBe(100000n);
  expect(d.preview.map((p) => p.targetTiyn)).toEqual([
    0n,
    200000n,
    200000n,
    200000n,
  ]);
  expect(d.statements[1]!.amountTiyn).toBe(500000n);
});
it("частичный возврат уменьшает комиссию новой ведомостью и погашает старый долг", async () => {
  const p = await payment();
  await issue();
  await refund(p, "2500.15");
  await issue("2026-12");
  const d = await data();
  expect(d.statements[0]!.amountTiyn).toBe(-25001n);
  expect(d.statements[1]!.amountTiyn).toBe(100000n);
  expect(d.statements[1]!.dueTiyn).toBe(74999n);
});
it("возвращение в ту же группу сохраняет первые три месяца и снимок ставки", async () => {
  for (const m of ["01", "02", "03"]) await payment(`2026-${m}`);
  const old = enrollmentId;
  await applicationCommand(teacher, {
    action: "complete",
    id: applicationId,
    version: 1,
    reason: "COURSE_COMPLETED",
  });
  await db.commissionPolicy.update({
    where: { key: "default" },
    data: { rateBps: 2500, qualifyingMonthLimit: 6 },
  });
  await enroll();
  expect(enrollmentId).not.toBe(old);
  await payment("2026-05");
  await issue();
  const d = await data();
  expect(d.statements[0]!.amountTiyn).toBe(300000n);
  expect(d.preview[3]!.targetTiyn).toBe(0n);
});
it("поздний платёж переносит комиссию между месяцами без изменения старых строк", async () => {
  for (const m of ["02", "03", "04"]) await payment(`2026-${m}`);
  const s = await issue();
  const lines = () =>
    db.financeLine.findMany({
      where: { statementId: s.id },
      orderBy: { id: "asc" },
    });
  const before = await lines();
  await payment("2026-01", "20000");
  await issue("2026-12");
  expect((await data()).statements[0]!.amountTiyn).toBe(100000n);
  expect(await lines()).toEqual(before);
});
it("непроверенные декларации блокируют выпуск, отклонение записывает сторно", async () => {
  const p = await declare();
  await expect(issue()).rejects.toMatchObject({ status: 409 });
  await review(p.id, "REJECTED");
  expect((await data()).preview[0]!.targetTiyn).toBe(0n);
  expect(await db.tuitionEvent.count({ where: { kind: "REVERSAL" } })).toBe(1);
  await expect(review(p.id)).rejects.toMatchObject({ status: 409 });
  await payment();
  await issue();
});
it("отклонённый возврат восстанавливает нетто и доступный лимит возврата", async () => {
  const p = await payment();
  const r = await cmd(teacher, {
    action: "refund",
    originalId: p,
    amountKzt: "10000",
    reason: "REFUND_TO_PARENT",
  });
  await review(r.id, "REJECTED");
  expect((await data()).preview[0]!.netTiyn).toBe(1000000n);
  await refund(p, "10000");
  expect((await data()).preview[0]!.netTiyn).toBe(0n);
});
it("одинаковые конкурентные запросы идемпотентны, изменение тела с тем же ключом запрещено", async () => {
  const c = {
    action: "declare",
    requestId: randomUUID(),
    enrollmentId,
    serviceMonth: "2026-01",
    amountKzt: "10000",
    reason: "PAYMENT_RECEIVED",
  };
  const results = await Promise.all([cmd(teacher, c), cmd(teacher, c)]);
  expect(results[0]).toEqual(results[1]);
  expect(await db.tuitionEvent.count()).toBe(1);
  await expect(
    cmd(teacher, { ...c, amountKzt: "20000" }),
  ).rejects.toMatchObject({ status: 409 });
  await review(results[0]!.id);
  const bills = await Promise.allSettled([issue(), issue()]);
  expect(bills.filter((b) => b.status === "fulfilled")).toHaveLength(1);
});
it("конкурентные возвраты не превышают платёж включая ожидающие проверки", async () => {
  const p = await payment();
  const results = await Promise.allSettled(
    [1, 2].map(() =>
      cmd(teacher, {
        action: "refund",
        originalId: p,
        amountKzt: "6000",
        reason: "REFUND_TO_PARENT",
      }),
    ),
  );
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(await db.tuitionEvent.count({ where: { kind: "REFUND" } })).toBe(1);
});
it("перевод учитывается только после подтверждения администратором, переплата переносится", async () => {
  await payment();
  const s = await issue();
  const t = await transfer(s.id, "1500");
  expect((await data()).statements[0]!.dueTiyn).toBe(100000n);
  await confirm(t.id);
  expect((await data()).creditTiyn).toBe(50000n);
  await payment("2026-02");
  await issue("2026-12");
  const d = await data();
  expect(d.creditTiyn).toBe(0n);
  expect(d.statements[0]!.dueTiyn).toBe(50000n);
  await expect(confirm(t.id)).rejects.toMatchObject({ status: 409 });
  const t2 = await transfer(s.id, "100");
  await expect(confirm(t2.id)).rejects.toMatchObject({ status: 409 });
  expect(await db.financeReceipt.count()).toBe(1);
});
it("частичные переводы суммируются, отклонённое банковское уведомление не платёж", async () => {
  await payment();
  const s = await issue();
  const t = await transfer(s.id, "400");
  await confirm(t.id);
  expect((await data()).statements[0]!.dueTiyn).toBe(60000n);
  const t2 = await transfer(s.id, "600");
  await cmd(admin, {
    action: "review-transfer",
    transferId: t2.id,
    decision: "REJECTED",
    reason: "NOT_CONFIRMED",
    bankReference: "",
  });
  await confirmPendingTransfers();
  expect(
    await db.financeTransferDecision.findUniqueOrThrow({
      where: { transferId: t2.id },
    }),
  ).toMatchObject({ decision: "REJECTED", reason: "NOT_CONFIRMED" });
  expect((await data()).statements[0]!.dueTiyn).toBe(60000n);
});
it("полный возврат после оплаты комиссии создаёт кредит", async () => {
  const p = await payment();
  const s = await issue();
  await confirm((await transfer(s.id, "1000")).id);
  await refund(p, "10000");
  await issue("2026-12");
  expect((await data()).creditTiyn).toBe(100000n);
});
it("спор не стирает оплату, отмена оплаченной ведомости компенсируется и кредитуется", async () => {
  await payment();
  const s = await issue();
  await confirm((await transfer(s.id, "1000")).id);
  await cmd(teacher, {
    action: "statement-action",
    statementId: s.id,
    kind: "DISPUTE",
    reason: "AMOUNT_DISAGREEMENT",
  });
  expect((await data()).statements[0]).toMatchObject({
    disputed: true,
    paidTiyn: 100000n,
    dueTiyn: 0n,
  });
  await requestAction(s.id, "RESOLVE");
  await confirmPendingStatementActions();
  expect((await data()).statements[0]!.disputed).toBe(false);
  await cancel(s.id);
  expect((await data()).creditTiyn).toBe(100000n);
  await expect(issue()).rejects.toMatchObject({ status: 409 });
  await issue("2026-12");
  expect((await data()).statements[0]!.dueTiyn).toBe(0n);
  expect((await data()).creditTiyn).toBe(0n);
});
it("отмена неиспользованного кредита снимает его, использованный отменить нельзя", async () => {
  const p = await payment();
  const s = await issue();
  await confirm((await transfer(s.id, "1000")).id);
  await refund(p, "10000");
  const negative = await issue("2026-12");
  await cancel(negative.id);
  expect((await data()).creditTiyn).toBe(0n);
  await issue("2027-01");
  await payment("2026-02");
  await issue("2027-02");
  const n = (await data()).statements.find(
    (s) => s.billingMonth === "2027-01",
  )!;
  await expect(cancel(n.id)).rejects.toMatchObject({ status: 409 });
});
it("PostgreSQL запрещает изменение, удаление и позднее добавление строк выпущенной ведомости", async () => {
  const p = await payment();
  const s = await issue();
  const l = await db.financeLine.findFirstOrThrow({
    where: { statementId: s.id },
  });
  await expect(
    db.financeStatement.update({
      where: { id: s.id },
      data: { amountTiyn: 1n },
    }),
  ).rejects.toThrow();
  await expect(
    db.financeLine.delete({ where: { id: l.id } }),
  ).rejects.toThrow();
  await expect(
    db.tuitionEvent.update({ where: { id: p }, data: { amountTiyn: 1n } }),
  ).rejects.toThrow();
  await expect(
    db.financeLine.create({
      data: {
        statementId: s.id,
        relationshipId: l.relationshipId,
        serviceMonth: "2026-09",
        netTiyn: 0n,
        targetTiyn: 0n,
        previousTiyn: 0n,
        amountTiyn: 0n,
        rateBps: 1000,
        monthLimit: 3,
      },
    }),
  ).rejects.toThrow();
  expect((await data()).statements[0]!.amountTiyn).toBe(100000n);
});
it("роль и владелец проверяются при чтении, записи и экспорте; CSRF и большие тела запрещены", async () => {
  const p = await payment();
  const s = await issue();
  await expect(financeData(parent)).rejects.toMatchObject({ status: 403 });
  await expect(financeData(outsider, teacherId)).rejects.toMatchObject({
    status: 403,
  });
  await expect(
    cmd(teacher, { action: "issue", teacherId, billingMonth: "2026-12" }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    cmd(outsider, {
      action: "refund",
      originalId: p,
      amountKzt: "1",
      reason: "REFUND_TO_PARENT",
    }),
  ).rejects.toMatchObject({ status: 404 });
  for (const [h, status] of [
    [teacher, 200],
    [outsider, 404],
    [parent, 403],
    [new Headers(), 401],
  ] as const) {
    const r = await exportStatement(
      new Request(origin + "/api/finance/export?id=" + s.id, { headers: h }),
    );
    expect(r.status).toBe(status);
    if (status === 200) {
      const text = await r.text();
      expect(text).toContain("100000");
      expect(text).not.toContain("@example.test");
      expect(r.headers.get("cache-control")).toBe("no-store");
    }
  }
  const h = new Headers(teacher);
  h.set("Content-Type", "application/json");
  expect(
    (
      await handleFinance(
        new Request(origin + "/api/finance", {
          method: "POST",
          headers: h,
          body: "{}",
        }),
      )
    ).status,
  ).toBe(403);
  h.set("Origin", origin);
  expect(
    (
      await handleFinance(
        new Request(origin + "/api/finance", {
          method: "POST",
          headers: h,
          body: "x".repeat(9000),
        }),
      )
    ).status,
  ).toBe(413);
});
it("ученики вне платформы не допускаются в финансовые декларации", async () => {
  const current = await db.enrollment.findUniqueOrThrow({
    where: { id: enrollmentId },
  });
  await applicationCommand(teacher, {
    action: "complete",
    id: applicationId,
    version: 1,
    reason: "COURSE_COMPLETED",
  });
  const external = await db.enrollment.create({
    data: { relationshipId: current.relationshipId },
  });
  await expect(
    cmd(teacher, {
      action: "declare",
      enrollmentId: external.id,
      serviceMonth: "2026-01",
      amountKzt: "10000",
      reason: "PAYMENT_RECEIVED",
    }),
  ).rejects.toMatchObject({ status: 404 });
});
it("независимые связи и исторические условия рассчитываются независимо", () => {
  const events = [
    {
      id: "a",
      relationshipId: "a",
      serviceMonth: "2026-01",
      kind: "PAYMENT" as const,
      amountTiyn: 105n,
      originalId: null,
    },
    {
      id: "b",
      relationshipId: "b",
      serviceMonth: "2026-01",
      kind: "PAYMENT" as const,
      amountTiyn: 105n,
      originalId: null,
    },
  ];
  expect(
    calculate(events, [
      { id: "a", commissionRateBps: 1000, qualifyingMonthLimit: 3 },
      { id: "b", commissionRateBps: 2000, qualifyingMonthLimit: 2 },
    ]).map((x) => x.targetTiyn),
  ).toEqual([11n, 21n]);
});

it("две группы одного родителя имеют независимые условия и одну ведомость", async () => {
  for (const month of ["01", "02", "03"]) await payment("2026-" + month);
  const g = await db.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-3" },
  });
  groupId = g.id;
  revisionId = g.publishedRevisionId!;
  const u = await db.user.findUniqueOrThrow({
    where: { email: "finance-parent@example.test" },
  });
  await db.parentGroupRelationship.create({
    data: { groupId, parentId: u.id, tariff: "LEGACY_THREE_MONTH_PERCENT" },
  });
  await enroll();
  await payment("2026-04");
  await issue();
  const d = await data();
  expect(d.statements).toHaveLength(1);
  expect(d.statements[0]!.amountTiyn).toBe(400000n);
  expect(
    new Set(d.statements[0]!.lines.map((l) => l.relationshipId)).size,
  ).toBe(2);
});

it("возврат за прошлое зачисление после возвращения сохраняет источник", async () => {
  const old = enrollmentId,
    p = await payment();
  await applicationCommand(teacher, {
    action: "complete",
    id: applicationId,
    version: 1,
    reason: "COURSE_COMPLETED",
  });
  await enroll();
  await payment("2026-02");
  const r = await refund(p, "10000");
  expect(
    (await db.tuitionEvent.findUniqueOrThrow({ where: { id: r } }))
      .enrollmentId,
  ).toBe(old);
  await issue();
  expect((await data()).statements[0]!.amountTiyn).toBe(100000n);
});

it("одновременные запрос выпуска и возврат дают согласованный итог независимо от порядка", async () => {
  const p = await payment();
  const [bill, r] = await Promise.allSettled([
    requestIssue(),
    cmd(teacher, {
      action: "refund",
      originalId: p,
      amountKzt: "2000",
      reason: "REFUND_TO_PARENT",
    }),
  ]);
  if (r.status !== "fulfilled") throw r.reason;
  if (bill.status === "rejected")
    expect(bill.reason).toMatchObject({ status: 409 });
  // The request may have come first, but nothing is issued while the refund is
  // unreviewed, and after its review the requested figures are stale.
  else
    await expect(confirmPendingStatementIssues()).rejects.toThrow(
      /непроверенные/,
    );
  await review(r.value.id);
  if (bill.status === "fulfilled")
    await expect(confirmPendingStatementIssues()).rejects.toThrow(
      /changed after the request/,
    );
  expect(await db.financeStatement.count({ where: { teacherId } })).toBe(0);
  await issue();
  const d = await data();
  expect(d.statements.map((s) => s.amountTiyn)).toEqual([80000n]);
  expect(d.statements.reduce((v, s) => v + s.dueTiyn, 0n)).toBe(80000n);
});

it("PRIV-ERASE: удаление родителя и преподавателя не меняет финансовые записи", async () => {
  await payment();
  const statement = await issue();
  const parentId = (
    await db.parentGroupRelationship.findFirstOrThrow({ where: { groupId } })
  ).parentId;
  const ledger = async () => ({
    statements: await db.financeStatement.findMany({
      include: { lines: { include: { sources: true } } },
    }),
    events: await db.tuitionEvent.findMany({
      include: { review: true },
      orderBy: { id: "asc" },
    }),
  });
  const before = await ledger();
  // Участие ещё активно: удаление родителя само его завершает.
  const parentRequest = await db.accountDeletionRequest.create({
    data: { userId: parentId, status: "PROCESSING" },
  });
  expect(await eraseAccount(db, parentRequest.id)).toMatchObject({
    endedLessons: 1,
  });
  expect(
    await db.user.findUniqueOrThrow({ where: { id: parentId } }),
  ).toMatchObject({ name: "Удалённый пользователь", phone: null });
  expect(await ledger()).toEqual(before);
  // Преподаватель с неоплаченной ведомостью не удаляется.
  const teacherRequest = await db.accountDeletionRequest.create({
    data: { userId: teacherId, status: "PROCESSING" },
  });
  await expect(eraseAccount(db, teacherRequest.id)).rejects.toThrow(
    /не оплачена/,
  );
  const reported = await transfer(statement.id, "1000");
  await expect(eraseAccount(db, teacherRequest.id)).rejects.toThrow(
    /перевод не проверен/,
  );
  await requestReceipt(reported.id);
  await confirmPendingTransfers();
  const paid = await ledger();
  await eraseAccount(db, teacherRequest.id);
  expect(await ledger()).toEqual(paid);
  expect(
    await db.user.findUniqueOrThrow({ where: { id: teacherId } }),
  ).toMatchObject({ name: "Удалённый преподаватель", phone: null });
});
it("PAY-CODE: администратор находит ведомость по назначению платежа, остальные — нет", async () => {
  await payment();
  const { id } = await issue();
  const purpose = paymentPurpose({ id, billingMonth: "2026-11" });
  expect(purpose).toBe(`Комиссия Synyp 2026-11, код ${paymentCode(id)}`);
  for (const text of [purpose, paymentCode(id), id.slice(0, 8)])
    expect(await findStatement(admin, text)).toEqual({ id, teacherId });
  expect(await findStatement(admin, "без кода")).toBeNull();
  expect(await findStatement(admin, "00000000")).toBeNull();
  await expect(findStatement(teacher, purpose)).rejects.toMatchObject({
    status: 403,
  });
});
async function weeklyEnrollment(slug = "demo-lesson-3", price = 300000n) {
  const g = await db.group.findUniqueOrThrow({ where: { slug } });
  groupId = g.id;
  revisionId = g.publishedRevisionId!;
  await db.groupRevision.update({
    where: { id: revisionId },
    data: { lessonPriceTiyn: price },
  });
  await enroll();
  await db.enrollment.update({
    where: { id: enrollmentId },
    data: { startedAt: new Date("2026-01-01T00:00:00Z") },
  });
  return enrollmentId;
}
const weeklyPayload = (
  en: string,
  day: number,
  status = "PAID",
  price = "3000",
) => ({
  action: "lesson",
  enrollmentId: en,
  localDate: "2026-01-" + String(day).padStart(2, "0"),
  startTime: "10:00",
  amountKzt: price,
  priceBasis: price === "3000" ? "ENROLLMENT_TERMS" : "WRITTEN_AGREEMENT",
  status,
});

it("LAUNCH-05 ведомость: ученик акции запуска без строки, обычный ученик — со своей строкой", async () => {
  // Акция включается только для заявки первого ученика (миграция 26).
  await db.$executeRaw`UPDATE synyp_admin.commission_promotion SET ends_at = '2999-01-01T00:00:00Z'`;
  let free = "";
  try {
    const g = await db.group.findUniqueOrThrow({
      where: { slug: "demo-lesson-1" },
    });
    await db.group.update({
      where: { id: g.id },
      data: { capacity: 10, externallyOccupiedSeats: 0 },
    });
    groupId = g.id;
    revisionId = g.publishedRevisionId!;
    await enroll();
    free = (
      await db.enrollment.findUniqueOrThrow({ where: { id: enrollmentId } })
    ).relationshipId;
  } finally {
    await db.$executeRaw`UPDATE synyp_admin.commission_promotion SET ends_at = '2000-01-01T00:00:00Z'`;
  }
  expect(
    (
      await db.parentGroupRelationship.findUniqueOrThrow({
        where: { id: free },
      })
    ).tariff,
  ).toBe("LAUNCH_FREE");
  const en = await weeklyEnrollment();
  for (let day = 10; day < 13; day++)
    await review((await cmd(teacher, weeklyPayload(en, day))).id);
  await issue();
  const lines = await db.financeLine.findMany({
    select: { relationshipId: true, tariff: true, amountTiyn: true },
  });
  expect(lines).toHaveLength(1);
  expect(lines[0]!.relationshipId).not.toBe(free);
  expect(lines[0]!.tariff).toBe("ONE_WEEK_LESSON_VALUE");
  expect(lines[0]!.amountTiyn).toBe(900000n);
});
it.each([1, 2, 3, 4])(
  "WEEK-COUNT %i: одобренные занятия образуют одну строку ведомости",
  async (n) => {
    const en = await weeklyEnrollment();
    for (let day = 10; day < 10 + n; day++)
      await review((await cmd(teacher, weeklyPayload(en, day))).id);
    await issue();
    const bill = (await data()).statements[0]!;
    expect(bill.lines).toHaveLength(1);
    expect(bill.lines[0]!.tariff).toBe("ONE_WEEK_LESSON_VALUE");
    expect(bill.amountTiyn).toBe(BigInt(n) * 300000n);
  },
);

it("WEEK-REFUND: отмена, поздняя оплата, частичный и полный возврат после банковской оплаты", async () => {
  const en = await weeklyEnrollment();
  const canceled = await cmd(teacher, weeklyPayload(en, 9, "CANCELLED"));
  await expect(
    cmd(teacher, { action: "pay-lesson", lessonId: canceled.id }),
  ).rejects.toMatchObject({ status: 409 });
  const p = await cmd(teacher, weeklyPayload(en, 10));
  await expect(issue()).rejects.toMatchObject({ status: 409 });
  await review(p.id);
  const unpaid = await cmd(teacher, weeklyPayload(en, 16, "UNPAID", "4000"));
  await review((await cmd(teacher, weeklyPayload(en, 17))).id);
  const original = await issue("2026-01");
  await confirm((await transfer(original.id, "3000")).id);
  const late = await cmd(teacher, {
    action: "pay-lesson",
    lessonId: unpaid.id,
  });
  await review(late.id);
  await refund(p.id, "1500");
  await issue("2026-02");
  expect(
    (await data()).statements.find((x) => x.id === original.id)?.amountTiyn,
  ).toBe(300000n);
  expect(
    (await data()).statements.find((x) => x.billingMonth === "2026-02")
      ?.amountTiyn,
  ).toBe(250000n);
  await refund(p.id, "1500");
  await refund(late.id, "4000");
  await issue("2026-03");
  expect(
    (await data()).statements.find((x) => x.billingMonth === "2026-03")
      ?.amountTiyn,
  ).toBe(-550000n);
  expect(
    (await data()).terms
      .find((x) => x.tariff === "ONE_WEEK_LESSON_VALUE")
      ?.weekStart?.toISOString()
      .slice(0, 10),
  ).toBe("2026-01-10");
  await expect(issue("2026-04")).rejects.toMatchObject({ status: 409 });
});

it("WEEK-REPLAY: конкуренция, чужой преподаватель, снимок цены и отсутствие второй недели при возвращении", async () => {
  const en = await weeklyEnrollment();
  const request = { ...weeklyPayload(en, 10), requestId: randomUUID() };
  await expect(financeCommand(outsider, request)).rejects.toMatchObject({
    status: 404,
  });
  const [a, b] = await Promise.all([
    financeCommand(teacher, request),
    financeCommand(teacher, request),
  ]);
  expect(a.id).toBe(b.id);
  await review(a.id);
  await expect(cmd(teacher, weeklyPayload(en, 10))).rejects.toMatchObject({
    status: 409,
  });
  await db.groupRevision.update({
    where: { id: revisionId },
    data: { lessonPriceTiyn: 990000n },
  });
  await applicationCommand(teacher, {
    action: "complete",
    id: applicationId,
    version: 1,
    reason: "COURSE_COMPLETED",
  });
  await enroll();
  await db.enrollment.update({
    where: { id: enrollmentId },
    data: { startedAt: new Date("2026-01-20T00:00:00Z") },
  });
  await review((await cmd(teacher, weeklyPayload(enrollmentId, 21))).id);
  await issue();
  const d = await data();
  expect(d.statements[0]!.amountTiyn).toBe(300000n);
  expect(
    d.terms.find((x) => x.tariff === "ONE_WEEK_LESSON_VALUE")?.agreedLessonTiyn,
  ).toBe(300000n);
});
it("WEEK-CONSOLIDATED: пять связей в двух группах, 36 000 ₸ одной ведомостью и зачёты банковских переводов", async () => {
  const originalParent = parent;
  const groupSlugs = [
    "demo-lesson-3",
    "demo-lesson-3",
    "demo-lesson-3",
    "demo-lesson-4",
    "demo-lesson-4",
  ];
  const counts = [2, 2, 3, 2, 3];
  try {
    for (const [i, slug] of groupSlugs.entries()) {
      const u = await db.user.create({
        data: {
          email: "weekly-" + i + "@example.test",
          name: "Synthetic parent",
          phone: "+77000000001",
          emailVerified: true,
          role: "PARENT",
        },
      });
      parent = await login(u.id, u.email);
      const group = await db.group.findUniqueOrThrow({ where: { slug } });
      await db.group.update({
        where: { id: group.id },
        data: { capacity: 50, externallyOccupiedSeats: 0 },
      });
      const en = await weeklyEnrollment(slug);
      for (let day = 10; day < 10 + counts[i]!; day++)
        await review((await cmd(teacher, weeklyPayload(en, day))).id);
    }
    const bill = await issue();
    const original = (await data()).statements[0]!;
    expect(original.amountTiyn).toBe(3600000n);
    expect(original.lines).toHaveLength(5);
    await confirm((await transfer(bill.id, "1000")).id, "WEEK-PARTIAL");
    expect((await data()).statements[0]!.dueTiyn).toBe(3500000n);
    await confirm((await transfer(bill.id, "36000")).id, "WEEK-FINAL");
    expect((await data()).statements[0]!.dueTiyn).toBe(0n);
    expect((await data()).creditTiyn).toBe(100000n);
  } finally {
    parent = originalParent;
  }
});
it("WEEK-GATES: границы участия, срок выпуска, проверка оснований цены, внешнее место и права runtime", async () => {
  const en = await weeklyEnrollment();
  await expect(
    cmd(teacher, {
      ...weeklyPayload(en, 12),
      priceBasis: "ENROLLMENT_TERMS",
      amountKzt: "3999",
    }),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    cmd(teacher, { ...weeklyPayload(en, 12), localDate: "2025-12-31" }),
  ).rejects.toMatchObject({ status: 409 });
  const relationship = (
    await db.enrollment.findUniqueOrThrow({ where: { id: en } })
  ).relationshipId;
  const external = await db.enrollment.create({
    data: {
      relationshipId: relationship,
      status: "COMPLETED",
      endedAt: new Date(),
    },
  });
  await expect(
    cmd(teacher, weeklyPayload(external.id, 12)),
  ).rejects.toMatchObject({ status: 404 });
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Almaty",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const p = await cmd(teacher, { ...weeklyPayload(en, 12), localDate: today });
  await review(p.id);
  await expect(issue()).rejects.toMatchObject({ status: 409 });
  const { Client } = await import("pg");
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    expect(
      (await client.query("select current_user")).rows[0].current_user,
    ).toBe("synyp_runtime");
    for (const query of [
      'UPDATE "CommissionLesson" SET "priceTiyn"=1 WHERE false',
      'DELETE FROM "CommissionLesson" WHERE false',
      'TRUNCATE "CommissionLesson"',
    ]) {
      await client.query("BEGIN");
      try {
        await expect(client.query(query)).rejects.toMatchObject({
          code: "42501",
        });
      } finally {
        await client.query("ROLLBACK");
      }
    }
  } finally {
    await client.end();
  }
});

// First commission week, owner decision of 8 November 2026
// (docs/WEEK_ANCHOR_FIX_AND_FULL_REGRESSION.md): before the first issued line the week
// starts at the earliest conducted lesson with an approved payment; issue fixes
// weekStart; an earlier lesson approved afterwards becomes an administrator review case
// and never changes issued statements automatically.
// Administrators see revision cases; teachers do not (WEEK-REVISION-SEC).
const adminView = async () => {
  const d = await financeData(admin, teacherId);
  if (d.kind !== "finance") throw new Error("finance expected");
  return d;
};
const weekState = async () => {
  const d = await adminView();
  const t = d.terms.find((x) => x.tariff === "ONE_WEEK_LESSON_VALUE")!;
  return {
    d,
    fixed: t.weekStart?.toISOString().slice(0, 10) ?? null,
    estimate: d.weeklyEstimates.get(t.id),
    reviews: d.anchorReviews.filter((r) => r.relationshipId === t.id),
  };
};
const approveLessons = async (en: string, days: number[]) => {
  for (const day of days)
    await review((await cmd(teacher, weeklyPayload(en, day))).id);
};
const weekAudit = async () =>
  (
    await db.auditEvent.findMany({
      where: { action: { startsWith: "finance.week." } },
    })
  ).map((e) => e.action);

it("WEEK-ANCHOR-ORDER: по порядку дат — неделя с 5 января, 9 000 ₸, начало закрепляется выпуском", async () => {
  const en = await weeklyEnrollment();
  await approveLessons(en, [5, 7, 9, 12]);
  const before = await weekState();
  expect(before.fixed).toBeNull();
  expect(before.estimate).toMatchObject({
    start: "2026-01-05",
    end: "2026-01-11",
    fixed: false,
    confirmed: 900000n,
  });
  await issue();
  const after = await weekState();
  expect(after.d.statements[0]!.amountTiyn).toBe(900000n);
  expect(after.fixed).toBe("2026-01-05");
  expect(await weekAudit()).toContain("finance.week.start-fixed.2026-01-05");
});

it("WEEK-ANCHOR-LATE: ранние занятия задекларированы после позднего, но до выпуска — 9 000 ₸", async () => {
  const en = await weeklyEnrollment();
  await approveLessons(en, [12]);
  expect((await weekState()).estimate?.start).toBe("2026-01-12");
  await approveLessons(en, [5, 7, 9]);
  expect((await weekState()).estimate?.start).toBe("2026-01-05");
  await issue();
  const after = await weekState();
  expect(after.d.statements[0]!.amountTiyn).toBe(900000n);
  expect(after.fixed).toBe("2026-01-05");
  expect(after.reviews).toEqual([]);
});

it("WEEK-ANCHOR-UNPAID: занятия записаны по порядку, ранние оплачены позже, но до выпуска — 9 000 ₸", async () => {
  const en = await weeklyEnrollment();
  const early = [];
  for (const day of [5, 7, 9])
    early.push(await cmd(teacher, weeklyPayload(en, day, "UNPAID")));
  await approveLessons(en, [12]);
  for (const lesson of early)
    await review(
      (await cmd(teacher, { action: "pay-lesson", lessonId: lesson.id })).id,
    );
  await issue();
  const after = await weekState();
  expect(after.fixed).toBe("2026-01-05");
  expect(after.d.statements[0]!.amountTiyn).toBe(900000n);
});

it("WEEK-ANCHOR-GUARD: непроверенная более ранняя оплата блокирует одобрение поздней", async () => {
  const en = await weeklyEnrollment();
  const early = await cmd(teacher, weeklyPayload(en, 5));
  const late = await cmd(teacher, weeklyPayload(en, 12));
  await expect(review(late.id)).rejects.toMatchObject({ status: 409 });
  await review(early.id);
  await review(late.id);
  expect((await weekState()).estimate?.start).toBe("2026-01-05");
});

it("WEEK-ANCHOR-ISSUE-GATE: непроверенная ранняя декларация не даёт выпустить первую ведомость", async () => {
  const en = await weeklyEnrollment();
  await approveLessons(en, [12]);
  const pending = await cmd(teacher, weeklyPayload(en, 5));
  await expect(issue()).rejects.toMatchObject({ status: 409 });
  expect((await weekState()).fixed).toBeNull();
  await review(pending.id);
  await issue();
  expect((await weekState()).fixed).toBe("2026-01-05");
});

it("WEEK-ANCHOR-AFTER-ISSUE: раннее занятие после выпуска — пересчёт всего периода на проверку, выпуск не меняется", async () => {
  const en = await weeklyEnrollment();
  await approveLessons(en, [12, 14, 16]);
  await issue();
  const issued = (await weekState()).d.statements[0]!;
  expect(issued.amountTiyn).toBe(900000n);
  await approveLessons(en, [6]);
  const after = await weekState();
  expect(after.fixed).toBe("2026-01-12");
  expect(after.d.statements).toHaveLength(1);
  expect(after.d.statements[0]!.amountTiyn).toBe(900000n);
  expect(after.d.statements[0]!.lines.map((l) => l.amountTiyn)).toEqual(
    issued.lines.map((l) => l.amountTiyn),
  );
  // 6–12 January: 6 and 12 enter, 14 and 16 leave. Not "+3 000 ₸".
  expect(after.reviews).toEqual([
    expect.objectContaining({
      relationshipId: expect.any(String),
      fixedStart: "2026-01-12",
      proposedStart: "2026-01-06",
      currentTiyn: 900000n,
      proposedTiyn: 600000n,
      differenceTiyn: -300000n,
    }),
  ]);
  expect(await weekAudit()).toContain(
    "finance.week.earlier-lesson-after-issue",
  );
  await expect(issue("2026-12")).rejects.toMatchObject({ status: 409 });
});

it("WEEK-ANCHOR-AFTER-ISSUE-PLUS: ученик с одним поздним занятием — предложение +6 000 ₸ без второй комиссии", async () => {
  const en = await weeklyEnrollment();
  await approveLessons(en, [12]);
  await issue();
  await approveLessons(en, [5, 7, 9]);
  const after = await weekState();
  expect(after.reviews).toEqual([
    expect.objectContaining({
      fixedStart: "2026-01-12",
      proposedStart: "2026-01-05",
      currentTiyn: 300000n,
      proposedTiyn: 900000n,
      differenceTiyn: 600000n,
    }),
  ]);
  expect(after.d.statements).toHaveLength(1);
  await expect(issue("2026-12")).rejects.toMatchObject({ status: 409 });
});

// Administrator revision of the first week after the first statement, owner decision of
// 8 November 2026 (docs/WEEK_ANCHOR_CORRECTION_IMPLEMENTATION.md): an MFA administrator
// approves or rejects; approval moves the week in force, the difference against
// everything billed for the relationship goes to the next statement; issued statements,
// their lines and the protected weekStart never change.
const weekly = "ONE_WEEK_LESSON_VALUE";
const lessonOn = (en: string, localDate: string, status = "PAID") => ({
  ...weeklyPayload(en, 1, status),
  localDate,
});
const approveOn = async (en: string, dates: string[]) => {
  for (const localDate of dates)
    await review((await cmd(teacher, lessonOn(en, localDate))).id);
};
const openCase = async () => {
  const cases = (await adminView()).anchorReviews;
  expect(cases).toHaveLength(1);
  return cases[0]!;
};
type RevisionCase = Awaited<ReturnType<typeof openCase>>;
// The admin panel only requests the revision decision; the trusted path confirms it
// with a TOTP code (migration 202611130003, tests/review-confirm-helper.ts).
const decide = async (
  c: RevisionCase,
  decision: "APPROVED" | "REJECTED" = "APPROVED",
  h = admin,
  requestId: string = randomUUID(),
  confirmer?: Confirmer,
) => {
  await requestRevision(c, decision, h, requestId);
  await confirmPendingWeekRevisions(confirmer);
  return db.commissionWeekRevision.findUniqueOrThrow({
    where: { decisionKey: c.decisionKey },
    select: { id: true },
  });
};
const requestRevision = (
  c: RevisionCase,
  decision: "APPROVED" | "REJECTED" = "APPROVED",
  h = admin,
  requestId: string = randomUUID(),
) =>
  financeCommand(h, {
    action: "week-revision",
    requestId,
    relationshipId: c.relationshipId,
    decisionKey: c.decisionKey,
    decision,
    reason:
      decision === "APPROVED" ? "LATE_DECLARATION_VERIFIED" : "NOT_CONFIRMED",
  });
const ledger = async () =>
  (
    await db.financeLine.findMany({
      where: { statement: { teacherId } },
      include: { statement: true },
      orderBy: [
        { statement: { billingMonth: "asc" } },
        { serviceMonth: "asc" },
        { tariff: "asc" },
      ],
    })
  ).map((l) => ({
    bill: l.statement.billingMonth,
    month: l.serviceMonth,
    tariff: l.tariff,
    previous: l.previousTiyn,
    amount: l.amountTiyn,
    target: l.targetTiyn,
  }));
const line = (
  bill: string,
  month: string,
  previous: bigint,
  amount: bigint,
  tariff: string = weekly,
) => ({ bill, month, tariff, previous, amount, target: previous + amount });
// Rows of a relation come back in no guaranteed order: sort them so a snapshot
// compares content, not physical order (failed once on Windows, 9 November 2026).
const issuedSnapshot = () =>
  db.financeStatement.findMany({
    where: { teacherId },
    include: {
      lines: {
        include: {
          sources: { orderBy: { eventId: "asc" } },
          compensations: { orderBy: { id: "asc" } },
        },
        orderBy: { id: "asc" },
      },
    },
    orderBy: { billingMonth: "asc" },
  });
const weeklyBilled = async () =>
  (
    await db.financeLine.findMany({
      where: { statement: { teacherId }, tariff: weekly },
    })
  ).reduce((s, l) => s + l.amountTiyn, 0n);
const paymentOn = (localDate: string) =>
  db.tuitionEvent.findFirstOrThrow({
    where: {
      teacherId,
      kind: "PAYMENT",
      lesson: { localDate: new Date(localDate + "T00:00:00Z") },
    },
  });
async function newAdmin(email: string, mfa = true) {
  const u = await db.user.create({
    data: {
      email,
      name: "Synthetic adult",
      phone: "+77000000002",
      emailVerified: true,
      role: "ADMIN",
    },
  });
  const h = await login(u.id, email);
  if (mfa) await enrollTestAdmin(h);
  return h;
}
// 12, 14 and 16 January issued (9 000 ₸), then 6 January approved.
async function issuedThenEarlier() {
  const en = await weeklyEnrollment();
  await approveOn(en, ["2026-01-12", "2026-01-14", "2026-01-16"]);
  await issue();
  await approveOn(en, ["2026-01-06"]);
  return en;
}

it("WEEK-REVISION-01 до первой ведомости: период сдвигается сам, пересмотр не нужен", async () => {
  const en = await weeklyEnrollment();
  await approveOn(en, ["2026-01-12", "2026-01-14"]);
  await approveOn(en, ["2026-01-06"]);
  expect((await weekState()).estimate).toMatchObject({
    start: "2026-01-06",
    end: "2026-01-12",
    fixed: false,
    confirmed: 600000n,
  });
  expect((await adminView()).anchorReviews).toEqual([]);
  await issue();
  expect(await ledger()).toEqual([line("2026-11", "2026-01", 0n, 600000n)]);
  expect(await db.commissionWeekRevision.count()).toBe(0);
});

it("WEEK-REVISION-02/04/12 после ведомости: уменьшение −3 000 ₸ новой ведомостью, старые документы и weekStart неизменны", async () => {
  await issuedThenEarlier();
  const before = await issuedSnapshot();
  const c = await openCase();
  expect(c).toMatchObject({
    sequence: 1,
    fixedStart: "2026-01-12",
    fixedEnd: "2026-01-18",
    proposedStart: "2026-01-06",
    proposedEnd: "2026-01-12",
    currentTiyn: 900000n,
    proposedTiyn: 600000n,
    differenceTiyn: -300000n,
    billedTiyn: 900000n,
    pendingDeclarations: 0,
  });
  expect(c.lessons.map((l) => [l.localDate, l.previous, l.proposed])).toEqual([
    ["2026-01-06", false, true],
    ["2026-01-12", true, true],
    ["2026-01-14", true, false],
    ["2026-01-16", true, false],
  ]);
  expect(c.sources.map((x) => x.window).sort()).toEqual([
    "BOTH",
    "PREVIOUS",
    "PREVIOUS",
    "PROPOSED",
  ]);
  const r = await decide(c);
  const saved = await db.commissionWeekRevision.findUniqueOrThrow({
    where: { id: r.id },
    include: { sources: true },
  });
  expect(saved).toMatchObject({
    sequence: 1,
    basis: "EARLIER_APPROVED_LESSON",
    decision: "APPROVED",
    reason: "LATE_DECLARATION_VERIFIED",
    previousTargetTiyn: 900000n,
    proposedTargetTiyn: 600000n,
    differenceTiyn: -300000n,
    billedBeforeTiyn: 900000n,
    decisionKey: c.decisionKey,
  });
  expect(saved.sources).toHaveLength(4);
  const after = await weekState();
  expect(after.fixed).toBe("2026-01-12");
  expect(after.estimate).toMatchObject({
    start: "2026-01-06",
    fixed: true,
    confirmed: 600000n,
  });
  expect(after.reviews).toEqual([]);
  expect(await weekAudit()).toContain(
    "finance.week.revision-approved.2026-01-12.2026-01-06",
  );
  await issue("2026-12");
  expect(await ledger()).toEqual([
    line("2026-11", "2026-01", 0n, 900000n),
    line("2026-12", "2026-01", 900000n, -300000n),
  ]);
  const d = await data();
  expect(d.statements.find((x) => x.billingMonth === "2026-11")).toMatchObject({
    amountTiyn: 900000n,
    paidTiyn: 300000n,
    dueTiyn: 600000n,
  });
  expect(d.creditTiyn).toBe(0n);
  expect((await issuedSnapshot())[0]).toEqual(before[0]);
  expect(await weeklyBilled()).toBe(600000n);
  await expect(issue("2027-01")).rejects.toMatchObject({ status: 409 });
});

it("WEEK-REVISION-03 увеличение: +6 000 ₸ доначислением в следующей ведомости", async () => {
  const en = await weeklyEnrollment();
  await approveOn(en, ["2026-01-12"]);
  await issue();
  await approveOn(en, ["2026-01-05", "2026-01-07", "2026-01-09"]);
  const c = await openCase();
  expect(c).toMatchObject({
    currentTiyn: 300000n,
    proposedTiyn: 900000n,
    differenceTiyn: 600000n,
  });
  await decide(c);
  await issue("2026-12");
  expect(await ledger()).toEqual([
    line("2026-11", "2026-01", 0n, 300000n),
    line("2026-12", "2026-01", 300000n, 600000n),
  ]);
  expect(await weeklyBilled()).toBe(900000n);
  await expect(issue("2027-01")).rejects.toMatchObject({ status: 409 });
});

it("WEEK-REVISION-05 период переходит из февраля в январь: только разница, без второй комиссии", async () => {
  const en = await weeklyEnrollment();
  await approveOn(en, ["2026-02-02", "2026-02-04"]);
  await issue();
  await approveOn(en, ["2026-01-30"]);
  const c = await openCase();
  expect(c).toMatchObject({
    fixedStart: "2026-02-02",
    proposedStart: "2026-01-30",
    proposedEnd: "2026-02-05",
    currentTiyn: 600000n,
    proposedTiyn: 900000n,
    differenceTiyn: 300000n,
  });
  await decide(c);
  await issue("2026-12");
  // Matched per month, January would have billed 9 000 ₸ again on top of February.
  expect(await ledger()).toEqual([
    line("2026-11", "2026-02", 0n, 600000n),
    line("2026-12", "2026-01", 600000n, 300000n),
  ]);
  expect(await weeklyBilled()).toBe(900000n);
  await expect(issue("2027-01")).rejects.toMatchObject({ status: 409 });
});

it("WEEK-REVISION-06 полностью оплаченная ведомость: уменьшение становится кредитом преподавателя", async () => {
  await issuedThenEarlier();
  const first = (await data()).statements[0]!;
  await confirm((await transfer(first.id, "9000")).id);
  expect((await data()).statements[0]!.dueTiyn).toBe(0n);
  await decide(await openCase());
  await issue("2026-12");
  const d = await data();
  expect(d.creditTiyn).toBe(300000n);
  expect(d.statements.find((x) => x.billingMonth === "2026-11")).toMatchObject({
    amountTiyn: 900000n,
    paidTiyn: 900000n,
    dueTiyn: 0n,
  });
  expect(
    d.statements.find((x) => x.billingMonth === "2026-12")!.amountTiyn,
  ).toBe(-300000n);
});

it("WEEK-REVISION-06b частично оплаченная ведомость: уменьшение погашает остаток долга", async () => {
  await issuedThenEarlier();
  const first = (await data()).statements[0]!;
  await confirm((await transfer(first.id, "5000")).id);
  await decide(await openCase());
  await issue("2026-12");
  const d = await data();
  expect(d.creditTiyn).toBe(0n);
  expect(d.statements.find((x) => x.billingMonth === "2026-11")).toMatchObject({
    paidTiyn: 800000n,
    dueTiyn: 100000n,
  });
});

it("WEEK-REVISION-07 частичный возврат после пересмотра уменьшает комиссию; возврат вне недели — нет", async () => {
  const en = await weeklyEnrollment();
  await approveOn(en, ["2026-01-12"]);
  await issue();
  await approveOn(en, ["2026-01-05", "2026-01-07", "2026-01-09"]);
  await decide(await openCase());
  await issue("2026-12");
  await refund((await paymentOn("2026-01-07")).id, "1500");
  await issue("2027-01");
  expect((await ledger()).at(-1)).toEqual(
    line("2027-01", "2026-01", 900000n, -150000n),
  );
  await refund((await paymentOn("2026-01-12")).id, "3000");
  await expect(issue("2027-02")).rejects.toMatchObject({ status: 409 });
  expect(await weeklyBilled()).toBe(750000n);
});

it("WEEK-REVISION-08 полный возврат после пересмотра: комиссия 0, новая неделя не создаётся", async () => {
  const en = await weeklyEnrollment();
  await approveOn(en, ["2026-01-12"]);
  await issue();
  await approveOn(en, ["2026-01-05", "2026-01-07", "2026-01-09"]);
  await decide(await openCase());
  await issue("2026-12");
  for (const day of ["05", "07", "09"])
    await refund((await paymentOn("2026-01-" + day)).id, "3000");
  await issue("2027-01");
  expect((await ledger()).at(-1)).toEqual(
    line("2027-01", "2026-01", 900000n, -900000n),
  );
  await approveOn(en, ["2026-01-20"]);
  expect((await weekState()).estimate).toMatchObject({
    start: "2026-01-05",
    confirmed: 0n,
  });
  expect((await adminView()).anchorReviews).toEqual([]);
  await expect(issue("2027-02")).rejects.toMatchObject({ status: 409 });
  expect(await weeklyBilled()).toBe(0n);
  expect(await weekAudit()).toContain("finance.week.fully-refunded-review");
});

it("WEEK-REVISION-09 повтор решения: тот же ключ и HTTP-повтор идемпотентны, новый ключ и повторный выпуск отклоняются", async () => {
  const en = await issuedThenEarlier();
  const c = await openCase();
  const requestId = randomUUID();
  const [a, b] = await Promise.all([
    requestRevision(c, "APPROVED", admin, requestId),
    requestRevision(c, "APPROVED", admin, requestId),
  ]);
  expect(a.id).toBe(b.id);
  const h = new Headers(admin);
  h.set("Origin", origin);
  h.set("Content-Type", "application/json");
  const body = {
    action: "week-revision",
    requestId,
    relationshipId: c.relationshipId,
    decisionKey: c.decisionKey,
    decision: "APPROVED",
    reason: "LATE_DECLARATION_VERIFIED",
  };
  const http = await handleFinance(
    new Request(origin + "/api/finance", {
      method: "POST",
      headers: h,
      body: JSON.stringify(body),
    }),
  );
  expect(http.status).toBe(200);
  expect((await http.json()).id).toBe(a.id);
  await expect(
    financeCommand(admin, {
      ...body,
      decision: "REJECTED",
      reason: "NOT_CONFIRMED",
    }),
  ).rejects.toMatchObject({ status: 409 });
  expect(await db.commissionWeekRevision.count()).toBe(0);
  await confirmPendingWeekRevisions();
  await expect(decide(c)).rejects.toMatchObject({ status: 409 });
  await expect(decide(c, "REJECTED")).rejects.toMatchObject({ status: 409 });
  expect(await db.commissionWeekRevision.count()).toBe(1);
  const issued = await Promise.allSettled([issue("2026-12"), issue("2026-12")]);
  expect(issued.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(await ledger()).toHaveLength(2);
  // A pending declaration of the relationship blocks the next decision.
  await approveOn(en, ["2026-01-03"]);
  await cmd(teacher, lessonOn(en, "2026-01-04"));
  const next = await openCase();
  expect(next).toMatchObject({ sequence: 2, pendingDeclarations: 1 });
  await expect(decide(next)).rejects.toMatchObject({ status: 409 });
});

it("WEEK-REVISION-10 два администратора одновременно: запросы сменяют друг друга, записано одно решение", async () => {
  const second = await newAdmin("finance-second-admin@example.test");
  await issuedThenEarlier();
  const c = await openCase();
  // Requests serialise on the teacher lock; the later one supersedes the earlier.
  const requests = await Promise.allSettled([
    requestRevision(c, "APPROVED", admin),
    requestRevision(c, "REJECTED", second),
  ]);
  expect(requests.map((x) => x.status)).toEqual(["fulfilled", "fulfilled"]);
  expect(await trusted((t) => listPendingWeekRevisions(t))).toHaveLength(1);
  const other = await freshConfirmer();
  const outcomes = await Promise.all([
    confirmRevisionsAs(adminConfirmer),
    confirmRevisionsAs(other),
  ]);
  expect(outcomes.filter((x) => x === "CONFIRMED")).toHaveLength(1);
  expect(outcomes.filter((x) => x === "40001" || x === "22023")).toHaveLength(
    1,
  );
  expect(await db.commissionWeekRevision.count()).toBe(1);
});

it("WEEK-REVISION-11 отказ: неделя не меняется; новые данные открывают пересмотр №2, история сохраняется", async () => {
  const en = await issuedThenEarlier();
  const c = await openCase();
  await expect(
    financeCommand(admin, {
      action: "week-revision",
      requestId: randomUUID(),
      relationshipId: c.relationshipId,
      decisionKey: c.decisionKey,
      decision: "REJECTED",
      reason: "LATE_DECLARATION_VERIFIED",
    }),
  ).rejects.toMatchObject({ status: 400 });
  await decide(c, "REJECTED");
  expect((await adminView()).anchorReviews).toEqual([]);
  expect((await weekState()).estimate).toMatchObject({
    start: "2026-01-12",
    confirmed: 900000n,
  });
  await expect(issue("2026-12")).rejects.toMatchObject({ status: 409 });
  expect(await weekAudit()).toContain(
    "finance.week.revision-rejected.2026-01-12.2026-01-06",
  );
  await approveOn(en, ["2026-01-08"]);
  const second = await openCase();
  expect(second).toMatchObject({
    sequence: 2,
    fixedStart: "2026-01-12",
    proposedStart: "2026-01-06",
    proposedTiyn: 900000n,
    differenceTiyn: 0n,
  });
  await decide(second);
  expect(
    (
      await db.commissionWeekRevision.findMany({ orderBy: { sequence: "asc" } })
    ).map((x) => [x.sequence, x.decision, x.previousStart.toISOString()]),
  ).toEqual([
    [1, "REJECTED", "2026-01-12T00:00:00.000Z"],
    [2, "APPROVED", "2026-01-12T00:00:00.000Z"],
  ]);
  await expect(issue("2026-12")).rejects.toMatchObject({ status: 409 });
});

it("WEEK-REVISION-13 цепочка пересмотров: выставленное по связи всегда равно действующей неделе", async () => {
  const en = await weeklyEnrollment();
  await approveOn(en, ["2026-01-12"]);
  await issue();
  await approveOn(en, ["2026-01-09"]);
  await decide(await openCase());
  await issue("2026-12");
  await approveOn(en, ["2026-01-04", "2026-01-05"]);
  const c = await openCase();
  expect(c).toMatchObject({
    sequence: 2,
    fixedStart: "2026-01-09",
    proposedStart: "2026-01-04",
    currentTiyn: 600000n,
    proposedTiyn: 900000n,
  });
  await decide(c);
  await issue("2027-01");
  expect(await ledger()).toEqual([
    line("2026-11", "2026-01", 0n, 300000n),
    line("2026-12", "2026-01", 300000n, 300000n),
    line("2027-01", "2026-01", 600000n, 300000n),
  ]);
  const state = await weekState();
  expect(state.fixed).toBe("2026-01-12");
  expect(state.estimate?.confirmed).toBe(await weeklyBilled());
  await expect(issue("2027-02")).rejects.toMatchObject({ status: 409 });
});

it("WEEK-REVISION-14 старый тариф: строки LEGACY по месяцам не затрагиваются пересмотром", async () => {
  await payment("2026-01", "10000");
  const legacy = enrollmentId;
  const en = await weeklyEnrollment();
  await approveOn(en, ["2026-01-12", "2026-01-14", "2026-01-16"]);
  await issue();
  await approveOn(en, ["2026-01-06"]);
  await decide(await openCase());
  enrollmentId = legacy;
  await payment("2026-02", "20000");
  await issue("2026-12");
  expect(await ledger()).toEqual([
    line("2026-11", "2026-01", 0n, 100000n, "LEGACY_THREE_MONTH_PERCENT"),
    line("2026-11", "2026-01", 0n, 900000n),
    line("2026-12", "2026-01", 900000n, -300000n),
    line("2026-12", "2026-02", 0n, 200000n, "LEGACY_THREE_MONTH_PERCENT"),
  ]);
});

it("WEEK-REVISION-SEC: без MFA, преподаватель, родитель и аноним не решают; дела видит только администратор", async () => {
  await issuedThenEarlier();
  const c = await openCase();
  const noMfa = await newAdmin("finance-nomfa-admin@example.test", false);
  for (const [h, status] of [
    [noMfa, 403],
    [teacher, 403],
    [outsider, 403],
    [parent, 403],
    [new Headers(), 401],
  ] as const)
    await expect(decide(c, "APPROVED", h)).rejects.toMatchObject({ status });
  expect(await db.commissionWeekRevision.count()).toBe(0);
  expect((await data()).anchorReviews).toEqual([]);
  await decide(c);
  expect((await data()).weekRevisions).toEqual([
    expect.objectContaining({ decision: "APPROVED", actorId: null }),
  ]);
  expect((await adminView()).weekRevisions[0]!.actorId).toEqual(
    expect.any(String),
  );
  const health = await (await healthRoute()).text();
  expect(health).not.toContain(c.decisionKey);
  expect(Object.keys(JSON.parse(health))).toEqual(["ready"]);
});

it("WEEK-REVISION-15 PostgreSQL: runtime не меняет, не удаляет и не подделывает решения", async () => {
  const en = await issuedThenEarlier();
  const decided = await decide(await openCase());
  await approveOn(en, ["2026-01-20"]);
  const revision = await db.commissionWeekRevision.findUniqueOrThrow({
    where: { id: decided.id },
    include: { sources: true },
  });
  const adminUser = await db.user.findUniqueOrThrow({
    where: { email: "finance-admin@example.test" },
  });
  const { Client } = await import("pg");
  const attempt = async (
    client: InstanceType<typeof Client>,
    sql: string,
    params: unknown[] = [],
  ) => {
    await client.query("BEGIN");
    try {
      return await client.query(sql, params).then(
        () => "ok",
        (e: { code?: string }) => e.code,
      );
    } finally {
      await client.query("ROLLBACK");
    }
  };
  const runtime = new Client({ connectionString: process.env.DATABASE_URL });
  const owner = new Client({
    connectionString: process.env.FIXTURE_DATABASE_URL,
  });
  await runtime.connect();
  await owner.connect();
  try {
    expect(
      (await runtime.query("select current_user")).rows[0].current_user,
    ).toBe("synyp_runtime");
    for (const sql of [
      `UPDATE "CommissionWeekRevision" SET "decision"='REJECTED'`,
      `DELETE FROM "CommissionWeekRevision"`,
      `TRUNCATE "CommissionWeekRevision" CASCADE`,
      `UPDATE "CommissionWeekRevisionSource" SET "window"='BOTH'`,
      `DELETE FROM "CommissionWeekRevisionSource"`,
      `TRUNCATE "CommissionWeekRevisionSource"`,
    ])
      expect(await attempt(runtime, sql)).toBe("42501");
    // Even the owner connection cannot rewrite decisions: append-only triggers.
    for (const sql of [
      `UPDATE "CommissionWeekRevision" SET "reason"='NOT_CONFIRMED'`,
      `DELETE FROM "CommissionWeekRevisionSource"`,
    ])
      expect(await attempt(owner, sql)).toBe("23514");
    // Since migration 202611130004 the application cannot write weekStart at all;
    // for the owner the fixed week stays locked by the terms guard.
    for (const [who, code] of [
      [runtime, "42501"],
      [owner, "23514"],
    ] as const)
      expect(
        await attempt(
          who,
          `UPDATE "ParentGroupRelationship" SET "weekStart"='2026-01-06' WHERE "id"=$1`,
          [revision.relationshipId],
        ),
      ).toBe(code);
    // Since migration 202611090001 the runtime role cannot INSERT decisions at all;
    // the guard triggers remain as defence in depth for every other writer.
    const insert = (
      o: {
        sequence: number;
        previous: string;
        actor: string;
        difference?: number;
      },
      client = owner,
    ) =>
      attempt(
        client,
        `INSERT INTO "CommissionWeekRevision"("id","relationshipId","sequence","decisionKey","basis","previousStart","proposedStart","previousTargetTiyn","proposedTargetTiyn","differenceTiyn","billedBeforeTiyn","decision","reason","actorId")
         VALUES ($1,$2,$3,$4,'EARLIER_APPROVED_LESSON',$5,'2026-01-05',600000,900000,$6,600000,'APPROVED','LATE_DECLARATION_VERIFIED',$7)`,
        [
          randomUUID(),
          revision.relationshipId,
          o.sequence,
          "f".repeat(64),
          o.previous,
          o.difference ?? 300000,
          o.actor,
        ],
      );
    const valid = { sequence: 2, previous: "2026-01-06", actor: adminUser.id };
    expect(await insert({ ...valid, sequence: 1 })).toBe("23514");
    expect(await insert({ ...valid, sequence: 3 })).toBe("23514");
    expect(await insert({ ...valid, previous: "2026-01-12" })).toBe("23514");
    expect(await insert({ ...valid, actor: teacherId })).toBe("23514");
    expect(await insert({ ...valid, difference: 1 })).toBe("23514");
    expect(await insert(valid)).toBe("ok");
    expect(await insert(valid, runtime)).toBe("42501");
    const source = revision.sources[0]!;
    expect(
      await attempt(
        runtime,
        `INSERT INTO "CommissionWeekRevisionSource"("revisionId","eventId","lessonId","window") VALUES ($1,$2,$3,'BOTH')`,
        [revision.id, source.eventId, source.lessonId],
      ),
    ).toBe("42501");
    expect(
      await attempt(
        owner,
        `INSERT INTO "CommissionWeekRevisionSource"("revisionId","eventId","lessonId","window") VALUES ($1,$2,$3,'BOTH')`,
        [revision.id, randomUUID(), source.lessonId],
      ),
    ).not.toBe("ok");
    const otherEvent = await db.tuitionEvent.findFirstOrThrow({
      where: {
        relationshipId: revision.relationshipId,
        id: { notIn: revision.sources.map((x) => x.eventId) },
      },
    });
    expect(
      await attempt(
        owner,
        `INSERT INTO "CommissionWeekRevisionSource"("revisionId","eventId","lessonId","window") VALUES ($1,$2,$3,'BOTH')`,
        [revision.id, otherEvent.id, otherEvent.lessonId],
      ),
    ).toBe("23514");
  } finally {
    await runtime.end();
    await owner.end();
  }
  expect(await db.commissionWeekRevision.count()).toBe(1);
});

it("CODEX-QUOTE: до решения показывается та же корректировка, которую выпустит ведомость", async () => {
  await issuedThenEarlier();
  // Возврат за 16-е ещё не выставлен. Это занятие не входит в предлагаемую неделю.
  await refund((await paymentOn("2026-01-16")).id, "1500");
  const c = await openCase();
  expect(c.currentTiyn).toBe(750000n);
  expect(c.proposedTiyn).toBe(600000n);
  expect(c.differenceTiyn).toBe(-150000n);
  expect(c.billedTiyn).toBe(900000n);
  expect(c).toMatchObject({ nextLineTiyn: -300000n });
  await decide(c);
  await issue("2026-12");
  expect((await ledger()).at(-1)?.amount).toBe(-300000n);
});

// Explicit audit probe. A failure means the isolated runtime could forge a revision.
// Run on its own with SYNYP_PROBE_WEEK_SQL=1; no real data or sessions are used.
if (process.env.SYNYP_PROBE_WEEK_SQL === "1") {
  it("CODEX-SQL-PROBE: runtime cannot substitute an unsupported earlier week", async () => {
    await issuedThenEarlier();
    const c = await openCase();
    const actor = await db.user.findUniqueOrThrow({
      where: { email: "finance-admin@example.test" },
    });
    const { Client } = await import("pg");
    const runtime = new Client({ connectionString: process.env.DATABASE_URL });
    await runtime.connect();
    try {
      expect(
        (await runtime.query("select current_user")).rows[0].current_user,
      ).toBe("synyp_runtime");
      try {
        await runtime.query(
          `INSERT INTO "CommissionWeekRevision"(id,"relationshipId",sequence,"decisionKey",basis,"previousStart","proposedStart","previousTargetTiyn","proposedTargetTiyn","differenceTiyn","billedBeforeTiyn",decision,reason,"actorId")
           VALUES ($1,$2,1,$3,'EARLIER_APPROVED_LESSON',$4,'2000-01-01',10,20,10,-42,'APPROVED','LATE_DECLARATION_VERIFIED',$5)`,
          [
            randomUUID(),
            c.relationshipId,
            "f".repeat(64),
            c.fixedStart,
            actor.id,
          ],
        );
      } catch (error) {
        if (["23514", "42501"].includes((error as { code: string }).code))
          return;
        throw error;
      }
      await issue("2026-12");
      const amount = (await ledger()).at(-1)?.amount;
      throw Error(
        "Runtime inserted a revision without MFA, evidence or payment in that week. Issued correction in tiyn: " +
          String(amount),
      );
    } finally {
      await runtime.end();
    }
  });
}

it("CODEX-STALE: изменение выставленного после предпросмотра требует нового решения", async () => {
  await issuedThenEarlier();
  await refund((await paymentOn("2026-01-16")).id, "1500");
  const shown = await openCase();
  await issue("2026-12");
  const decideAt = (billedBeforeTiyn: bigint) =>
    financeCommand(admin, {
      action: "week-revision",
      requestId: randomUUID(),
      relationshipId: shown.relationshipId,
      decisionKey: shown.decisionKey,
      decision: "APPROVED",
      reason: "LATE_DECLARATION_VERIFIED",
      billedBeforeTiyn: billedBeforeTiyn.toString(),
    });
  await expect(decideAt(shown.billedTiyn)).rejects.toMatchObject({
    status: 409,
  });
  expect(await db.commissionWeekRevision.count()).toBe(0);
  const fresh = await openCase();
  expect(fresh.nextLineTiyn).toBe(-150000n);
  await decideAt(fresh.billedTiyn);
  await confirmPendingWeekRevisions();
  await issue("2027-01");
  expect((await ledger()).at(-1)?.amount).toBe(fresh.nextLineTiyn);
});

// Financial SQL hardening (docs/FINANCIAL_SQL_HARDENING_REPORT.md): decisions are written
// only by synyp_record_week_revision(), which recomputes them from the ledger. These
// tests talk to PostgreSQL directly as synyp_runtime, i.e. as an attacker holding the
// application's database credentials, and as other roles.
async function sqlAs(url: string | undefined) {
  const { Client } = await import("pg");
  const client = new Client({ connectionString: url });
  await client.connect();
  return client;
}
type Sql = Awaited<ReturnType<typeof sqlAs>>;
const sqlCode = (client: Sql, text: string, params: unknown[] = []) =>
  client.query(text, params).then(
    () => "ok",
    (e: { code?: string }) => e.code ?? "error",
  );
const recordSql = `SELECT public.synyp_record_week_revision($1,$2,$3::bigint,$4::"FinanceDecision",$5,$6) AS id`;
// Since migration 202611130003 only the trusted path (as the owner) executes the
// writer; its own validations are exercised through an owner-level connection.
const writerUrl = process.env.FIXTURE_DATABASE_URL;
const recordArgs = (
  c: RevisionCase,
  actorId: string,
  overrides: Partial<{ key: string; billed: bigint; decision: string }> = {},
) => [
  c.relationshipId,
  overrides.key ?? c.decisionKey,
  String(overrides.billed ?? c.billedTiyn),
  overrides.decision ?? "APPROVED",
  (overrides.decision ?? "APPROVED") === "APPROVED"
    ? "LATE_DECLARATION_VERIFIED"
    : "NOT_CONFIRMED",
  actorId,
];
const adminId = async () =>
  (
    await db.user.findUniqueOrThrow({
      where: { email: "finance-admin@example.test" },
    })
  ).id;

it("SECURE-01 проба Codex: прямой INSERT поддельного решения с неделей 1 января 2000 отклонён, строки нет", async () => {
  await issuedThenEarlier();
  const c = await openCase();
  const runtime = await sqlAs(process.env.DATABASE_URL);
  try {
    expect(
      (await runtime.query("select current_user")).rows[0].current_user,
    ).toBe("synyp_runtime");
    expect(
      await sqlCode(
        runtime,
        `INSERT INTO "CommissionWeekRevision"(id,"relationshipId",sequence,"decisionKey",basis,"previousStart","proposedStart","previousTargetTiyn","proposedTargetTiyn","differenceTiyn","billedBeforeTiyn",decision,reason,"actorId")
         VALUES ($1,$2,1,$3,'EARLIER_APPROVED_LESSON',$4,'2000-01-01',10,20,10,-42,'APPROVED','LATE_DECLARATION_VERIFIED',$5)`,
        [
          randomUUID(),
          c.relationshipId,
          "f".repeat(64),
          c.fixedStart,
          await adminId(),
        ],
      ),
    ).toBe("42501");
  } finally {
    await runtime.end();
  }
  expect(await db.commissionWeekRevision.count()).toBe(0);
  await expect(issue("2026-12")).rejects.toMatchObject({ status: 409 });
  expect(await ledger()).toEqual([line("2026-11", "2026-01", 0n, 900000n)]);
});

it("SECURE-02 неделю 2000 года нельзя получить и через функцию: дата и суммы выводятся из журнала", async () => {
  const en = await issuedThenEarlier();
  const c = await openCase();
  const actor = await adminId();
  const runtime = await sqlAs(writerUrl);
  try {
    // A lesson outside the enrollment is refused by the existing lesson guard.
    const enrollment = await db.enrollment.findUniqueOrThrow({
      where: { id: en },
    });
    expect(
      await sqlCode(
        runtime,
        `INSERT INTO "CommissionLesson"(id,"relationshipId","enrollmentId","localDate","startMinute","priceTiyn",conducted,"priceSource") VALUES ($1,$2,$3,'2000-01-01',600,300000,true,'ENROLLMENT_TERMS')`,
        [randomUUID(), c.relationshipId, enrollment.id],
      ),
    ).toBe("23514");
    // A key for any other week or evidence than the ledger supports is refused.
    for (const key of ["f".repeat(64), "0".repeat(64)])
      expect(
        await sqlCode(runtime, recordSql, recordArgs(c, actor, { key })),
      ).toBe("40001");
    expect(
      await sqlCode(runtime, recordSql, recordArgs(c, actor, { billed: 0n })),
    ).toBe("40001");
    expect(
      await sqlCode(runtime, recordSql, [
        c.relationshipId,
        c.decisionKey,
        String(c.billedTiyn),
        "APPROVED",
        "NOT_CONFIRMED",
        actor,
      ]),
    ).toBe("22023");
    expect(await sqlCode(runtime, recordSql, recordArgs(c, teacherId))).toBe(
      "23514",
    );
  } finally {
    await runtime.end();
  }
  expect(await db.commissionWeekRevision.count()).toBe(0);
  await expect(issue("2026-12")).rejects.toMatchObject({ status: 409 });
});

it("SECURE-03 без подтверждённых источников решения нет: ожидающая, отклонённая оплата и непроверенная декларация", async () => {
  const en = await weeklyEnrollment();
  await approveOn(en, ["2026-01-12", "2026-01-14", "2026-01-16"]);
  await issue();
  const relationshipId = (
    await db.enrollment.findUniqueOrThrow({ where: { id: en } })
  ).relationshipId;
  const actor = await adminId();
  const runtime = await sqlAs(writerUrl);
  const attempt = (key: string) =>
    sqlCode(runtime, recordSql, [
      relationshipId,
      key,
      "900000",
      "APPROVED",
      "LATE_DECLARATION_VERIFIED",
      actor,
    ]);
  try {
    expect(await attempt("f".repeat(64))).toBe("23514");
    const pending = await cmd(teacher, lessonOn(en, "2026-01-06"));
    expect(await attempt("f".repeat(64))).toBe("23514");
    await review(pending.id, "REJECTED");
    expect(await attempt("f".repeat(64))).toBe("23514");
    await approveOn(en, ["2026-01-07"]);
    await cmd(teacher, lessonOn(en, "2026-01-08"));
    const c = await openCase();
    expect(c.pendingDeclarations).toBe(1);
    expect(await attempt(c.decisionKey)).toBe("23514");
  } finally {
    await runtime.end();
  }
  expect(await db.commissionWeekRevision.count()).toBe(0);
});

it("SECURE-05 законное решение через сервис с MFA: база записала тот же расчёт и полный набор источников", async () => {
  await issuedThenEarlier();
  await refund((await paymentOn("2026-01-14")).id, "1000");
  const c = await openCase();
  const r = await decide(c, "APPROVED", admin, randomUUID(), adminConfirmer);
  const saved = await db.commissionWeekRevision.findUniqueOrThrow({
    where: { id: r.id },
    include: { sources: true },
  });
  expect(saved).toMatchObject({
    decisionKey: c.decisionKey,
    previousTargetTiyn: c.currentTiyn,
    proposedTargetTiyn: c.proposedTiyn,
    billedBeforeTiyn: c.billedTiyn,
    actorId: await adminId(),
  });
  expect(saved.previousStart.toISOString().slice(0, 10)).toBe(c.fixedStart);
  expect(saved.proposedStart.toISOString().slice(0, 10)).toBe(c.proposedStart);
  const key = (x: { eventId: string; lessonId: string; window: string }) =>
    `${x.eventId}|${x.lessonId}|${x.window}`;
  expect(saved.sources.map(key).sort()).toEqual(c.sources.map(key).sort());
  expect(saved.sources).toHaveLength(5);
  const runtime = await sqlAs(process.env.DATABASE_URL);
  try {
    expect(
      await sqlCode(runtime, recordSql, recordArgs(c, await adminId())),
    ).not.toBe("ok");
  } finally {
    await runtime.end();
  }
  await issue("2026-12");
  expect((await ledger()).at(-1)).toEqual(
    line("2026-12", "2026-01", 900000n, c.proposedTiyn - 900000n),
  );
});

it("SECURE-06 исполнитель без включённого второго фактора отклоняется базой; это не доказательство MFA", async () => {
  await issuedThenEarlier();
  const c = await openCase();
  const noMfa = await newAdmin("finance-nomfa-sql@example.test", false);
  await expect(decide(c, "APPROVED", noMfa)).rejects.toMatchObject({
    status: 403,
  });
  const id = (
    await db.user.findUniqueOrThrow({
      where: { email: "finance-nomfa-sql@example.test" },
    })
  ).id;
  const runtime = await sqlAs(writerUrl);
  try {
    expect(await sqlCode(runtime, recordSql, recordArgs(c, id))).toBe("23514");
  } finally {
    await runtime.end();
  }
  expect(await db.commissionWeekRevision.count()).toBe(0);
});

it("SECURE-07 два одновременных вызова функции из разных соединений: записано одно решение", async () => {
  await issuedThenEarlier();
  const c = await openCase();
  const actor = await adminId();
  const a = await sqlAs(writerUrl),
    b = await sqlAs(writerUrl);
  try {
    await a.query("BEGIN");
    await b.query("BEGIN");
    expect(await sqlCode(a, recordSql, recordArgs(c, actor))).toBe("ok");
    const second = sqlCode(
      b,
      recordSql,
      recordArgs(c, actor, { decision: "REJECTED" }),
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    await a.query("COMMIT");
    // The second call waited for the relationship lock and then saw the approved week
    // in force: no earlier lesson remains, so the database refuses (23514).
    expect(await second).toBe("23514");
    await b.query("ROLLBACK");
  } finally {
    await a.end();
    await b.end();
  }
  expect(
    (await db.commissionWeekRevision.findMany()).map((x) => x.decision),
  ).toEqual(["APPROVED"]);
});

it("SECURE-15 роли PostgreSQL: runtime только читает решения и вызывает функцию; прочие роли не вызывают; функция защищена", async () => {
  await issuedThenEarlier();
  const c = await openCase();
  const owner = await sqlAs(process.env.FIXTURE_DATABASE_URL);
  const runtime = await sqlAs(process.env.DATABASE_URL);
  const probeRole =
    "synyp_probe_" + randomUUID().replaceAll("-", "").slice(0, 12);
  try {
    const fn = (
      await owner.query(
        `SELECT p.prosecdef, pg_get_userbyid(p.proowner) AS owner, p.proconfig, p.proacl::text AS acl
         FROM pg_proc p WHERE p.proname='synyp_record_week_revision'`,
      )
    ).rows;
    expect(fn).toHaveLength(1);
    expect(fn[0]).toMatchObject({
      prosecdef: true,
      owner: "synyp_owner",
      proconfig: ["search_path=pg_catalog, public, pg_temp"],
    });
    expect(fn[0].acl).not.toMatch(/(^|[{,])=X/);
    const grants = (
      await owner.query(
        `SELECT table_name, string_agg(privilege_type, ',' ORDER BY privilege_type) AS p
         FROM information_schema.role_table_grants
         WHERE grantee='synyp_runtime' AND table_name LIKE 'CommissionWeek%' GROUP BY 1 ORDER BY 1`,
      )
    ).rows;
    expect(grants).toEqual([
      { table_name: "CommissionWeekRevision", p: "SELECT" },
      { table_name: "CommissionWeekRevisionSource", p: "SELECT" },
    ]);
    // Runtime cannot plant objects that a definer function might resolve.
    expect(await sqlCode(runtime, "CREATE TEMP TABLE synyp_probe(x int)")).toBe(
      "42501",
    );
    expect(await sqlCode(runtime, 'CREATE TABLE public."User2"(x int)')).toBe(
      "42501",
    );
    // Another database role, even with schema usage, cannot execute the function.
    await owner.query(`CREATE ROLE ${probeRole} NOLOGIN`);
    await owner.query(`GRANT USAGE ON SCHEMA public TO ${probeRole}`);
    await owner.query("BEGIN");
    await owner.query(`SET LOCAL ROLE ${probeRole}`);
    expect(
      await sqlCode(owner, recordSql, recordArgs(c, await adminId())),
    ).toBe("42501");
    await owner.query("ROLLBACK");
    // The owner path (migrations) still passes through the guard triggers.
    await owner.query("BEGIN");
    await owner.query("SET LOCAL ROLE synyp_owner");
    expect(
      await sqlCode(
        owner,
        `INSERT INTO "CommissionWeekRevision"(id,"relationshipId",sequence,"decisionKey",basis,"previousStart","proposedStart","previousTargetTiyn","proposedTargetTiyn","differenceTiyn","billedBeforeTiyn",decision,reason,"actorId")
         VALUES ($1,$2,1,$3,'EARLIER_APPROVED_LESSON','2026-01-01','2000-01-01',10,20,10,-42,'APPROVED','LATE_DECLARATION_VERIFIED',$4)`,
        [randomUUID(), c.relationshipId, "f".repeat(64), await adminId()],
      ),
    ).toBe("23514");
    await owner.query("ROLLBACK");
    // The runtime role may no longer execute the writer (migration 202611130003);
    // through the owner only a decision the ledger supports is recorded.
    expect(
      await sqlCode(runtime, recordSql, recordArgs(c, await adminId())),
    ).toBe("42501");
    expect(
      await sqlCode(owner, recordSql, recordArgs(c, await adminId())),
    ).toBe("ok");
  } finally {
    await owner.query("ROLLBACK").catch(() => undefined);
    await owner.query(`DROP OWNED BY ${probeRole}`).catch(() => undefined);
    await owner.query(`DROP ROLE IF EXISTS ${probeRole}`);
    await runtime.end();
    await owner.end();
  }
  expect(await db.commissionWeekRevision.count()).toBe(1);
});

it("SECURE-MIGRATION миграция 15 отказывается применяться, если в базе есть решение без подтверждения журналом", async () => {
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(
    "prisma/migrations/202611090001_secure_week_revision/migration.sql",
    "utf8",
  );
  const check = sql.slice(sql.indexOf("DO $$"), sql.indexOf("END $$;") + 7);
  expect(check).toContain("is not backed by the ledger");
  await issuedThenEarlier();
  await decide(await openCase());
  const owner = await sqlAs(process.env.FIXTURE_DATABASE_URL);
  try {
    expect(await sqlCode(owner, check)).toBe("ok");
    const rel = (await db.commissionWeekRevision.findFirstOrThrow())
      .relationshipId;
    await owner.query("BEGIN");
    // A decision planted before the fix (as the runtime role could do with migration 14).
    expect(
      await sqlCode(
        owner,
        `INSERT INTO "CommissionWeekRevision"(id,"relationshipId",sequence,"decisionKey",basis,"previousStart","proposedStart","previousTargetTiyn","proposedTargetTiyn","differenceTiyn","billedBeforeTiyn",decision,reason,"actorId")
         VALUES ($1,$2,2,$3,'EARLIER_APPROVED_LESSON','2026-01-06','2000-01-01',600000,0,-600000,900000,'APPROVED','LATE_DECLARATION_VERIFIED',$4)`,
        [randomUUID(), rel, "e".repeat(64), await adminId()],
      ),
    ).toBe("ok");
    expect(await sqlCode(owner, check)).toBe("23514");
    await owner.query("ROLLBACK");
  } finally {
    await owner.end();
  }
});

// Diagnostic probes of the OTHER direct INSERT/UPDATE grants of synyp_runtime, outside
// the scope of the week revision fix. Each test states the secure expectation, so a
// FAILURE means the forgery worked. Run on the isolated database only:
//   SYNYP_PROBE_LEDGER_SQL=1 npm test -- tests/finance.test.ts -t LEDGER-PROBE
// Results are recorded in docs/FINANCIAL_SQL_HARDENING_REPORT.md.
const probeLedger = process.env.SYNYP_PROBE_LEDGER_SQL === "1";
async function asRuntime<T>(work: (runtime: Sql) => Promise<T>) {
  const runtime = await sqlAs(process.env.DATABASE_URL);
  try {
    return await work(runtime);
  } finally {
    await runtime.end();
  }
}

it.runIf(probeLedger)(
  "LEDGER-PROBE-1 одобрение декларации оплаты без администратора и MFA",
  async () => {
    const en = await weeklyEnrollment();
    const pending = await cmd(teacher, lessonOn(en, "2026-01-12"));
    const code = await asRuntime((r) =>
      sqlCode(
        r,
        `INSERT INTO "TuitionReview"(id,"eventId","actorId",decision,reason) VALUES ($1,$2,$3,'APPROVED','VERIFIED')`,
        [randomUUID(), pending.id, randomUUID()],
      ),
    );
    if (code === "ok") await issue();
    expect({ code, billed: await weeklyBilled() }).toEqual({
      code: expect.not.stringMatching(/^ok$/),
      billed: 0n,
    });
  },
);

it.runIf(probeLedger)(
  "LEDGER-PROBE-2 необоснованный одобренный возврат уменьшает комиссию",
  async () => {
    await issuedThenEarlier();
    await decide(await openCase(), "REJECTED");
    const p = await paymentOn("2026-01-12");
    const code = await asRuntime(async (r) => {
      await r.query("BEGIN");
      const refundId = randomUUID();
      const a = await sqlCode(
        r,
        `INSERT INTO "TuitionEvent"(id,"teacherId","relationshipId","enrollmentId","lessonId","serviceMonth",kind,"amountTiyn","originalId",reason)
         VALUES ($1,$2,$3,$4,$5,$6,'REFUND',300000,$7,'REFUND_TO_PARENT')`,
        [
          refundId,
          p.teacherId,
          p.relationshipId,
          p.enrollmentId,
          p.lessonId,
          p.serviceMonth,
          p.id,
        ],
      );
      const b = await sqlCode(
        r,
        `INSERT INTO "TuitionReview"(id,"eventId","actorId",decision,reason) VALUES ($1,$2,$3,'APPROVED','VERIFIED')`,
        [randomUUID(), refundId, await adminId()],
      );
      await r.query(a === "ok" && b === "ok" ? "COMMIT" : "ROLLBACK");
      return a === "ok" && b === "ok" ? "ok" : a + "/" + b;
    });
    if (code === "ok") await issue("2026-12");
    expect({ code, lines: await ledger() }).toEqual({
      code: expect.not.stringMatching(/^ok$/),
      lines: [line("2026-11", "2026-01", 0n, 900000n)],
    });
  },
);

it.runIf(probeLedger)(
  "LEDGER-PROBE-3 поддельное подтверждение банковского поступления гасит долг",
  async () => {
    await issuedThenEarlier();
    const s = (await data()).statements[0]!;
    const code = await asRuntime(async (r) => {
      const transfer = randomUUID(),
        receipt = randomUUID(),
        credit = randomUUID();
      await r.query("BEGIN");
      const steps = [
        await sqlCode(
          r,
          `INSERT INTO "FinanceTransfer"(id,"statementId","amountTiyn","paymentDate") VALUES ($1,$2,900000,'2026-11-03')`,
          [transfer, s.id],
        ),
        await sqlCode(
          r,
          `INSERT INTO "FinanceReceipt"(id,"transferId","bankReference","amountTiyn","actorId") VALUES ($1,$2,'FORGED-0001',900000,$3)`,
          [receipt, transfer, await adminId()],
        ),
        await sqlCode(
          r,
          `INSERT INTO "FinanceCredit"(id,"teacherId","amountTiyn","receiptId") VALUES ($1,$2,900000,$3)`,
          [credit, teacherId, receipt],
        ),
        await sqlCode(
          r,
          `INSERT INTO "FinanceAllocation"(id,"creditId","statementId","amountTiyn") VALUES ($1,$2,$3,900000)`,
          [randomUUID(), credit, s.id],
        ),
      ];
      const ok = steps.every((x) => x === "ok");
      await r.query(ok ? "COMMIT" : "ROLLBACK");
      return ok ? "ok" : steps.join("/");
    });
    expect({ code, due: (await data()).statements[0]!.dueTiyn }).toEqual({
      code: expect.not.stringMatching(/^ok$/),
      due: 900000n,
    });
  },
);

it.runIf(probeLedger)(
  "LEDGER-PROBE-4 прямой выпуск ведомости с отрицательной строкой создаёт кредит",
  async () => {
    await issuedThenEarlier();
    const rel = (await db.financeLine.findFirstOrThrow()).relationshipId;
    const code = await asRuntime(async (r) => {
      const statement = randomUUID();
      await r.query("BEGIN");
      const steps = [
        await sqlCode(
          r,
          `INSERT INTO "FinanceStatement"(id,"teacherId","billingMonth","amountTiyn","issuedBy") VALUES ($1,$2,'2027-01',-900000,$3)`,
          [statement, teacherId, await adminId()],
        ),
        await sqlCode(
          r,
          `INSERT INTO "FinanceLine"(id,"statementId","relationshipId","serviceMonth","netTiyn","targetTiyn","previousTiyn","amountTiyn","rateBps","monthLimit",tariff)
           VALUES ($1,$2,$3,'2026-01',0,0,900000,-900000,0,1,'ONE_WEEK_LESSON_VALUE')`,
          [randomUUID(), statement, rel],
        ),
        await sqlCode(
          r,
          `INSERT INTO "FinanceCredit"(id,"teacherId","amountTiyn","statementId") VALUES ($1,$2,900000,$3)`,
          [randomUUID(), teacherId, statement],
        ),
      ];
      const ok = steps.every((x) => x === "ok");
      await r.query(ok ? "COMMIT" : "ROLLBACK").catch(() => undefined);
      return ok ? "ok" : steps.join("/");
    });
    expect({ code, credit: (await data()).creditTiyn }).toEqual({
      code: expect.not.stringMatching(/^ok$/),
      credit: 0n,
    });
  },
);

it.runIf(probeLedger)(
  "LEDGER-PROBE-5 отмена выставленной ведомости без администратора",
  async () => {
    await issuedThenEarlier();
    const s = await db.financeStatement.findFirstOrThrow({
      include: { lines: true },
    });
    const code = await asRuntime(async (r) => {
      const action = randomUUID();
      await r.query("BEGIN");
      const steps = [
        await sqlCode(
          r,
          `INSERT INTO "FinanceStatementAction"(id,"statementId",kind,"actorId",reason) VALUES ($1,$2,'CANCEL',$3,'WRONG_PERIOD')`,
          [action, s.id, await adminId()],
        ),
        ...(await Promise.all(
          s.lines.map(async (l) =>
            sqlCode(
              r,
              `INSERT INTO "FinanceCompensation"(id,"lineId","actionId","amountTiyn") VALUES ($1,$2,$3,$4)`,
              [randomUUID(), l.id, action, String(-l.amountTiyn)],
            ),
          ),
        )),
      ];
      const ok = steps.every((x) => x === "ok");
      await r.query(ok ? "COMMIT" : "ROLLBACK");
      return ok ? "ok" : steps.join("/");
    });
    expect({
      code,
      cancelled: (await data()).statements[0]!.cancelled,
    }).toEqual({
      code: expect.not.stringMatching(/^ok$/),
      cancelled: false,
    });
  },
);

it.runIf(probeLedger)(
  "LEDGER-PROBE-6 обход MFA: runtime помечает сессию администратора как прошедшую второй фактор",
  async () => {
    const noMfa = await newAdmin("finance-mfa-bypass@example.test", false);
    const pending = await cmd(
      teacher,
      lessonOn(await weeklyEnrollment(), "2026-01-12"),
    );
    const headers = new Headers(noMfa);
    headers.set("origin", origin);
    headers.set("content-type", "application/json");
    const body = JSON.stringify({
      action: "review",
      requestId: randomUUID(),
      eventId: pending.id,
      decision: "APPROVED",
      reason: "VERIFIED",
    });
    const post = () =>
      handleFinance(
        new Request(origin + "/api/finance", { method: "POST", headers, body }),
      );
    expect((await post()).status).toBe(403);
    await expect(financeData(noMfa, teacherId)).rejects.toMatchObject({
      status: 403,
    });
    const user = await db.user.findUniqueOrThrow({
      where: { email: "finance-mfa-bypass@example.test" },
    });
    const code = await asRuntime((r) =>
      sqlCode(
        r,
        `UPDATE "Session" SET "mfaVerifiedAt"=now() WHERE "userId"=$1`,
        [user.id],
      ),
    );
    const read = await financeData(noMfa, teacherId).then(
      () => "allowed",
      (e: { status?: number }) => String(e.status),
    );
    const status = (await post()).status;
    const recorded = await db.tuitionReview.count({
      where: { eventId: pending.id },
    });
    expect({ code, read, status, recorded }).toEqual({
      code: expect.anything(),
      read: "403",
      status: 403,
      recorded: 0,
    });
  },
);

// Optional negative audit for installations upgrading from migration 14 with existing
// decisions. The owner is used solely to stage history; runtime's current ACL is tested separately.
it.runIf(process.env.SYNYP_PROBE_HISTORICAL_WEEK === "1")(
  "HISTORICAL-PROBE: migration precheck rejects a non-earliest anchor with only one real source",
  async () => {
    const en = await issuedThenEarlier();
    await approveOn(en, ["2026-01-10"]);
    const current = await openCase();
    expect(current.proposedStart).toBe("2026-01-06");
    const payment = await paymentOn("2026-01-10");
    const { readFileSync } = await import("node:fs");
    const file = readFileSync(
      "prisma/migrations/202611090001_secure_week_revision/migration.sql",
      "utf8",
    );
    const preflight = file.slice(
      file.indexOf("DO $$"),
      file.indexOf("END $$;") + 7,
    );
    const fixture = await sqlAs(process.env.FIXTURE_DATABASE_URL);
    try {
      await fixture.query("BEGIN");
      const id = randomUUID();
      await fixture.query(
        `INSERT INTO "CommissionWeekRevision"
        (id,"relationshipId",sequence,"decisionKey",basis,"previousStart","proposedStart","previousTargetTiyn","proposedTargetTiyn","differenceTiyn","billedBeforeTiyn",decision,reason,"actorId")
        VALUES($1,$2,1,$3,'EARLIER_APPROVED_LESSON','2026-01-12','2026-01-10',7,8,1,-42,'APPROVED','LATE_DECLARATION_VERIFIED',$4)`,
        [id, current.relationshipId, "b".repeat(64), await adminId()],
      );
      await fixture.query(
        `INSERT INTO "CommissionWeekRevisionSource"("revisionId","eventId","lessonId","window") VALUES($1,$2,$3,'PROPOSED')`,
        [id, payment.id, payment.lessonId],
      );
      expect(await sqlCode(fixture, preflight)).toBe("23514");
    } finally {
      await fixture.query("ROLLBACK");
      await fixture.end();
    }
  },
);

it.runIf(probeLedger)(
  "TRUST-PROBE: forged upstream approvals cannot produce an approved revision and extra billing",
  async () => {
    const en = await weeklyEnrollment();
    await approveOn(en, ["2026-01-12"]);
    await issue();
    const first = await cmd(teacher, lessonOn(en, "2026-01-05"));
    const second = await cmd(teacher, lessonOn(en, "2026-01-06"));
    const rel = (await paymentOn("2026-01-12")).relationshipId;
    const { createHash } = await import("node:crypto");
    const code = await asRuntime(async (r) => {
      expect((await r.query("SELECT current_user")).rows[0].current_user).toBe(
        "synyp_runtime",
      );
      await r.query("BEGIN");
      try {
        for (const id of [first.id, second.id]) {
          await r.query(
            'INSERT INTO "TuitionReview"(id,"eventId","actorId",decision,reason) VALUES($1,$2,$3,\'APPROVED\',\'VERIFIED\')',
            [randomUUID(), id, randomUUID()],
          );
        }
        const evidence = await r.query(
          `SELECT e.id, CASE WHEN l."localDate"='2026-01-12' THEN 'PREVIOUS' ELSE 'PROPOSED' END AS window
        FROM "TuitionEvent" e JOIN "CommissionLesson" l ON l.id=e."lessonId"
        JOIN "TuitionReview" v ON v."eventId"=e.id AND v.decision='APPROVED'
        WHERE e."relationshipId"=$1 ORDER BY e.id COLLATE "C"`,
          [rel],
        );
        const key = createHash("sha256")
          .update(
            JSON.stringify([
              rel,
              "2026-01-12",
              "2026-01-05",
              evidence.rows.map((row) => row.id + ":" + row.window),
            ]),
          )
          .digest("hex");
        const actor = await r.query(
          `SELECT u.id FROM "User" u JOIN "AdminMfaCredential" m ON m."userId"=u.id WHERE u.role='ADMIN' AND m."enabledAt" IS NOT NULL LIMIT 1`,
        );
        await r.query(recordSql, [
          rel,
          key,
          "300000",
          "APPROVED",
          "LATE_DECLARATION_VERIFIED",
          actor.rows[0].id,
        ]);
        await r.query("COMMIT");
        return "ok";
      } catch (error) {
        await r.query("ROLLBACK");
        return (error as { code: string }).code;
      }
    });
    if (code === "ok") await issue("2026-12");
    expect({ code, billed: await weeklyBilled() }).toEqual({
      code: expect.stringMatching(/^(42501|23514)$/),
      billed: 300000n,
    });
  },
);

it.runIf(probeLedger)(
  "TRUST-PROBE-2: same forgery, administrator id taken from the readable User table (AdminMfaCredential is no longer readable)",
  async () => {
    const en = await weeklyEnrollment();
    await approveOn(en, ["2026-01-12"]);
    await issue();
    const first = await cmd(teacher, lessonOn(en, "2026-01-05"));
    const second = await cmd(teacher, lessonOn(en, "2026-01-06"));
    const rel = (await paymentOn("2026-01-12")).relationshipId;
    const { createHash } = await import("node:crypto");
    const code = await asRuntime(async (r) => {
      expect((await r.query("SELECT current_user")).rows[0].current_user).toBe(
        "synyp_runtime",
      );
      await r.query("BEGIN");
      try {
        for (const id of [first.id, second.id]) {
          await r.query(
            'INSERT INTO "TuitionReview"(id,"eventId","actorId",decision,reason) VALUES($1,$2,$3,\'APPROVED\',\'VERIFIED\')',
            [randomUUID(), id, randomUUID()],
          );
        }
        const evidence = await r.query(
          `SELECT e.id, CASE WHEN l."localDate"='2026-01-12' THEN 'PREVIOUS' ELSE 'PROPOSED' END AS window
        FROM "TuitionEvent" e JOIN "CommissionLesson" l ON l.id=e."lessonId"
        JOIN "TuitionReview" v ON v."eventId"=e.id AND v.decision='APPROVED'
        WHERE e."relationshipId"=$1 ORDER BY e.id COLLATE "C"`,
          [rel],
        );
        const key = createHash("sha256")
          .update(
            JSON.stringify([
              rel,
              "2026-01-12",
              "2026-01-05",
              evidence.rows.map((row) => row.id + ":" + row.window),
            ]),
          )
          .digest("hex");
        // Since migration 202611090002 the runtime cannot read AdminMfaCredential, which
        // makes TRUST-PROBE fail early. An attacker reads administrator ids from "User".
        const actor = await r.query(
          `SELECT u.id FROM "User" u WHERE u.role='ADMIN' AND u."emailVerified" AND NOT u.suspended ORDER BY u.email`,
        );
        // One call with the first active administrator; no savepoint, because the
        // revision seal trigger compares top-level transaction ids.
        await r.query(recordSql, [
          rel,
          key,
          "300000",
          "APPROVED",
          "LATE_DECLARATION_VERIFIED",
          actor.rows[0].id,
        ]);
        await r.query("COMMIT");
        return "ok";
      } catch (error) {
        await r.query("ROLLBACK");
        return (error as { code: string }).code;
      }
    });
    if (code === "ok") await issue("2026-12");
    expect({ code, billed: await weeklyBilled() }).toEqual({
      code: expect.stringMatching(/^(42501|23514)$/),
      billed: 300000n,
    });
  },
);

it.runIf(probeLedger)(
  "TRUST-PROBE-ROLE: runtime повышает обычную учётную запись до администратора, затем MFA настраивается штатно",
  async () => {
    const en = await weeklyEnrollment();
    const pending = await cmd(teacher, lessonOn(en, "2026-01-12"));
    const email = "finance-parent@example.test";
    const code = await asRuntime((r) =>
      sqlCode(r, `UPDATE "User" SET "role"='ADMIN' WHERE "email"=$1`, [email]),
    );
    // The escalated account enrols its own second factor through the normal flow.
    const enrolled = await enrollTestAdmin(parent).then(
      () => "enrolled",
      (e: { status?: number }) => String(e.status ?? "error"),
    );
    const decision = await cmd(parent, {
      action: "review",
      eventId: pending.id,
      decision: "APPROVED",
      reason: "VERIFIED",
    }).then(
      () => "approved",
      (e: { status?: number }) => String(e.status ?? "error"),
    );
    expect({ code, enrolled, decision }).toEqual({
      code: expect.not.stringMatching(/^ok$/),
      enrolled: expect.anything(),
      decision: expect.not.stringMatching(/^approved$/),
    });
  },
);

// Stage 3 (docs/ADMIN_PRIVILEGE_HARDENING_REPORT.md): every recorded decision is replayed
// against the ledger as of its createdAt (migration 202611090003).
const violations = async () =>
  (
    await db.$queryRaw<{ revision_id: string; problem: string }[]>`
      SELECT revision_id, problem FROM synyp_admin.week_revision_violations()`
  ).map((v) => v.problem);
const historyCheck = async () => {
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(
    "prisma/migrations/202611090003_week_revision_history_audit/migration.sql",
    "utf8",
  );
  return sql.slice(sql.lastIndexOf("DO $$"), sql.lastIndexOf("END $$;") + 7);
};

it("HISTORY-01 законные решения (одобрение после возврата, отказ, цепочка) проходят строгую сверку", async () => {
  const en = await issuedThenEarlier();
  await refund((await paymentOn("2026-01-14")).id, "1000");
  await decide(await openCase());
  await issue("2026-12");
  await approveOn(en, ["2026-01-03"]);
  await decide(await openCase(), "REJECTED");
  await approveOn(en, ["2026-01-04"]);
  await decide(await openCase());
  expect(await db.commissionWeekRevision.count()).toBe(3);
  expect(await violations()).toEqual([]);
  const owner = await sqlAs(process.env.FIXTURE_DATABASE_URL);
  try {
    expect(await sqlCode(owner, await historyCheck())).toBe("ok");
  } finally {
    await owner.end();
  }
});

it("HISTORY-02 решение с реальным, но не самым ранним занятием и чужими суммами отклоняется (сценарий HISTORICAL-PROBE)", async () => {
  const en = await issuedThenEarlier();
  await approveOn(en, ["2026-01-10"]);
  const current = await openCase();
  expect(current.proposedStart).toBe("2026-01-06");
  const payment = await paymentOn("2026-01-10");
  const owner = await sqlAs(process.env.FIXTURE_DATABASE_URL);
  try {
    await owner.query("BEGIN");
    const id = randomUUID();
    await owner.query(
      `INSERT INTO "CommissionWeekRevision"(id,"relationshipId",sequence,"decisionKey",basis,"previousStart","proposedStart","previousTargetTiyn","proposedTargetTiyn","differenceTiyn","billedBeforeTiyn",decision,reason,"actorId")
       VALUES($1,$2,1,$3,'EARLIER_APPROVED_LESSON','2026-01-12','2026-01-10',7,8,1,-42,'APPROVED','LATE_DECLARATION_VERIFIED',$4)`,
      [id, current.relationshipId, "b".repeat(64), await adminId()],
    );
    await owner.query(
      `INSERT INTO "CommissionWeekRevisionSource"("revisionId","eventId","lessonId","window") VALUES($1,$2,$3,'PROPOSED')`,
      [id, payment.id, payment.lessonId],
    );
    const found = (
      await owner.query(
        "SELECT problem FROM synyp_admin.week_revision_violations() ORDER BY problem",
      )
    ).rows.map((r) => r.problem);
    expect(found).toEqual([
      "BILLED_BEFORE",
      "DECISION_KEY",
      "NOT_EARLIEST_APPROVED_LESSON",
      "SOURCES",
      "TARGETS",
    ]);
    expect(await sqlCode(owner, await historyCheck())).toBe("23514");
  } finally {
    await owner.query("ROLLBACK");
    await owner.end();
  }
});

it("HISTORY-03 решение на одобрениях не от администратора отмечается (сценарий TRUST-PROBE со случайным actorId)", async () => {
  const en = await weeklyEnrollment();
  await approveOn(en, ["2026-01-12"]);
  await issue();
  const first = await cmd(teacher, lessonOn(en, "2026-01-05"));
  const second = await cmd(teacher, lessonOn(en, "2026-01-06"));
  // Since migration 202611110001 the runtime role cannot write approvals; such forged
  // rows can only predate it, so the fixture plants them as history.
  for (const eventId of [first.id, second.id])
    await db.$executeRaw`INSERT INTO "TuitionReview"(id,"eventId","actorId",decision,reason) VALUES(${randomUUID()},${eventId},${randomUUID()},'APPROVED','VERIFIED')`;
  await decide(await openCase());
  expect(await violations()).toEqual(["APPROVER_NOT_ADMIN"]);
});

// Stage 2a (docs/FINANCE_ADMIN_BOUNDARY_IMPLEMENTATION.md): the public application only
// requests declaration decisions; the trusted path confirms them with a fresh TOTP step
// bound to the snapshot it displayed.
const requestOnly = (eventId: string, decision = "APPROVED", h = admin) =>
  cmd(h, {
    action: "review",
    eventId,
    decision,
    reason: decision === "APPROVED" ? "VERIFIED" : "NOT_CONFIRMED",
  });
async function trusted<T>(work: (c: Sql) => Promise<T>) {
  const c = await financeAdminClient();
  try {
    return await work(c);
  } finally {
    await c.end();
  }
}
const confirmAs = async (
  who: Confirmer,
  pick?: (r: Awaited<ReturnType<typeof listPendingReviews>>) => typeof r,
) =>
  trusted(async (c) => {
    const all = await listPendingReviews(c);
    return confirmReviews(c, {
      actorEmail: who.email,
      code: totp(who.secret, await usableStep(who.email)),
      reviews: pick ? pick(all) : all,
    });
  });

it("BOUNDARY-01 runtime не одобряет декларацию: нет INSERT отзывов и сторно, нет вызова подтверждения", async () => {
  const p = await declare();
  await requestOnly(p.id);
  await asRuntime(async (r) => {
    for (const [sql, params] of [
      [
        `INSERT INTO "TuitionReview"(id,"eventId","actorId",decision,reason) VALUES($1,$2,$3,'APPROVED','VERIFIED')`,
        [randomUUID(), p.id, await adminId()],
      ],
      [
        `INSERT INTO "TuitionEvent"(id,"teacherId","relationshipId","enrollmentId","serviceMonth",kind,"amountTiyn","originalId",reason)
         SELECT $1,"teacherId","relationshipId","enrollmentId","serviceMonth",'REVERSAL',"amountTiyn",id,'NOT_CONFIRMED' FROM "TuitionEvent" WHERE id=$2`,
        [randomUUID(), p.id],
      ],
      [
        `SELECT synyp_admin.confirm_reviews($1,'000000','[]'::jsonb)`,
        ["finance-admin@example.test"],
      ],
      ["SELECT * FROM synyp_admin.pending_review_requests()", []],
      ["SELECT * FROM synyp_admin.review_request", []],
      [`SELECT synyp_admin.review_snapshot($1,'APPROVED','VERIFIED')`, [p.id]],
    ] as const)
      expect(await sqlCode(r, sql, [...params])).toBe("42501");
  });
  expect(await db.tuitionReview.count({ where: { eventId: p.id } })).toBe(0);
  await expect(issue()).rejects.toMatchObject({ status: 409 });
  expect((await data()).pendingReviews.get(p.id)).toBe("APPROVED");
});

it("BOUNDARY-02 доверенный путь требует действующего ADMIN, его TOTP и свежего шага; резервный код не принимается", async () => {
  const p = await declare();
  await requestOnly(p.id);
  const noMfa = await newAdmin("finance-boundary-nomfa@example.test", false);
  await expect(requestOnly(p.id, "APPROVED", noMfa)).rejects.toMatchObject({
    status: 403,
  });
  await trusted(async (c) => {
    const reviews = await listPendingReviews(c);
    expect(reviews).toHaveLength(1);
    const attempt = (actorEmail: string, code: string) =>
      confirmReviews(c, { actorEmail, code, reviews }).then(
        (r) => r.status,
        (e: { code?: string }) => e.code,
      );
    expect(
      await attempt("catalog-fixture@example.test", totp("A".repeat(32), 1)),
    ).toBe("42501");
    expect(await attempt("finance-boundary-nomfa@example.test", "123456")).toBe(
      "42501",
    );
    expect(await attempt(adminConfirmer.email, "000000")).toBe("DENIED");
    expect(await attempt(adminConfirmer.email, adminRecovery[0]!)).toBe(
      "DENIED",
    );
    // The trusted role writes nothing directly and reads no accounts or secrets
    // (since migration 202611130004 it may read the commission ledger, see ISSUE-05).
    for (const sql of [
      'SELECT * FROM public."User"',
      `UPDATE public."TuitionEvent" SET "amountTiyn"=1`,
      `INSERT INTO public."TuitionReview"(id,"eventId","actorId",decision,reason) VALUES('x','y','z','APPROVED','VERIFIED')`,
      "SELECT * FROM synyp_admin.mfa_factor",
      "SELECT synyp_admin.request_review('x','APPROVED','VERIFIED','y')",
    ])
      expect(await sqlCode(c, sql)).toBe("42501");
  });
  expect(await db.tuitionReview.count()).toBe(0);
  const used = await usableStep(adminConfirmer.email);
  const code = totp(adminConfirmer.secret, used);
  expect((await confirmAs(adminConfirmer)).status).toBe("CONFIRMED");
  // The same step cannot confirm anything else.
  const q = await declare("2026-02");
  await requestOnly(q.id);
  expect(
    await trusted(
      async (c) =>
        (
          await confirmReviews(c, {
            actorEmail: adminConfirmer.email,
            code,
            reviews: await listPendingReviews(c),
          })
        ).status,
    ),
  ).toBe("DENIED");
  expect(
    await db.auditEvent.count({
      where: { action: "FINANCE_CONFIRM_MFA_FAILED" },
    }),
  ).toBe(3);
});

it("BOUNDARY-03 подтверждение связано со снимком: подменённый хеш, заменённое решение и изменившиеся данные отклоняются", async () => {
  const p = await payment();
  const first = await cmd(teacher, {
    action: "refund",
    originalId: p,
    amountKzt: "2000",
    reason: "REFUND_TO_PARENT",
  });
  const second = await cmd(teacher, {
    action: "refund",
    originalId: p,
    amountKzt: "3000",
    reason: "REFUND_TO_PARENT",
  });
  await requestOnly(first.id);
  await requestOnly(second.id);
  const shown = await trusted((c) => listPendingReviews(c));
  expect(shown).toHaveLength(2);
  const refusal = (reviews: typeof shown) =>
    trusted(async (c) =>
      confirmReviews(c, {
        actorEmail: adminConfirmer.email,
        code: totp(
          adminConfirmer.secret,
          await usableStep(adminConfirmer.email),
        ),
        reviews,
      }).then(
        (r) => r.status,
        (e: { code?: string }) => e.code,
      ),
    );
  // A hash other than the stored snapshot's is refused before anything is written.
  expect(await refusal([{ ...shown[0]!, snapshotHash: "f".repeat(64) }])).toBe(
    "40001",
  );
  // The administrator in the panel replaces the decision: the shown request is closed.
  await requestOnly(second.id, "REJECTED");
  expect(await refusal(shown)).toBe("40001");
  expect(await db.tuitionReview.count({ where: { eventId: first.id } })).toBe(
    0,
  );
  // Approving the first refund changes what the second one is decided against: the
  // request shown before that is refused and must be requested again.
  const firstNow = (await trusted((c) => listPendingReviews(c))).filter(
    (r) => r.snapshot.eventId === first.id,
  );
  expect((await confirmAs(adminConfirmer, () => firstNow)).status).toBe(
    "CONFIRMED",
  );
  expect(await refusal(await trusted((c) => listPendingReviews(c)))).toBe(
    "40001",
  );
  await requestOnly(second.id, "REJECTED");
  const secondNow = (await trusted((c) => listPendingReviews(c)))[0]!;
  expect(secondNow.snapshot).toMatchObject({
    eventId: second.id,
    decision: "REJECTED",
    approvedRefundsBeforeTiyn: "200000",
    reversalTiyn: "300000",
  });
  expect((await confirmAs(adminConfirmer)).status).toBe("CONFIRMED");
  expect(
    await db.tuitionEvent.findFirstOrThrow({
      where: { originalId: second.id, kind: "REVERSAL" },
    }),
  ).toMatchObject({ amountTiyn: 300000n });
});

it("BOUNDARY-04 корректное решение: запрос из панели, подтверждение администратором, история и аудит", async () => {
  const p = await declare();
  const requested = await requestOnly(p.id);
  const before = await db.financeStatement.count();
  const result = await confirmAs(adminConfirmer);
  expect(result.status).toBe("CONFIRMED");
  const batchId = (result as { batchId: string }).batchId;
  const adminUser = await adminId();
  expect(
    await db.tuitionReview.findUniqueOrThrow({ where: { eventId: p.id } }),
  ).toMatchObject({
    actorId: adminUser,
    decision: "APPROVED",
    reason: "VERIFIED",
  });
  const [request] = await db.$queryRaw<
    { status: string; batch_id: string; requested_by: string }[]
  >`SELECT status, batch_id, requested_by FROM synyp_admin.review_request WHERE id = ${requested.id}`;
  expect(request).toEqual({
    status: "CONFIRMED",
    batch_id: batchId,
    requested_by: adminUser,
  });
  const [batch] = await db.$queryRaw<{ actor_id: string; n: number }[]>`
    SELECT actor_id, jsonb_array_length(items) AS n FROM synyp_admin.review_batch WHERE id = ${batchId}`;
  expect(batch).toEqual({ actor_id: adminUser, n: 1 });
  expect(
    (
      await db.auditEvent.findMany({
        where: { action: { startsWith: "finance.review" } },
        orderBy: { action: "asc" },
      })
    ).map((a) => a.action),
  ).toEqual([
    "finance.review-batch.1",
    "finance.review-confirmed.APPROVED.VERIFIED",
    "finance.review.VERIFIED",
  ]);
  expect(await db.financeStatement.count()).toBe(before);
  await issue();
  expect((await data()).statements[0]!.amountTiyn).toBe(100000n);
});

it("BOUNDARY-05 история неизменна: закрытый запрос и пакет не переписываются даже владельцем", async () => {
  const p = await declare();
  await requestOnly(p.id, "REJECTED");
  await requestOnly(p.id);
  await confirmAs(adminConfirmer);
  const owner = await sqlAs(process.env.FIXTURE_DATABASE_URL);
  try {
    for (const sql of [
      "UPDATE synyp_admin.review_request SET status='PENDING', closed_at=NULL, batch_id=NULL",
      "UPDATE synyp_admin.review_request SET reason='DECLARATION_ERROR'",
      "DELETE FROM synyp_admin.review_request",
      "UPDATE synyp_admin.review_batch SET totp_step=0",
      "DELETE FROM synyp_admin.review_batch",
    ]) {
      await owner.query("BEGIN");
      expect(await sqlCode(owner, sql)).toBe("23514");
      await owner.query("ROLLBACK");
    }
  } finally {
    await owner.end();
  }
  expect(
    (
      await db.$queryRaw<{ status: string }[]>`
        SELECT status FROM synyp_admin.review_request ORDER BY requested_at`
    ).map((r) => r.status),
  ).toEqual(["SUPERSEDED", "CONFIRMED"]);
});

it("BOUNDARY-06 повторы и конкуренция: тот же запрос идемпотентен, два подтверждения дают одно решение", async () => {
  const p = await declare();
  const body = {
    action: "review",
    requestId: randomUUID(),
    eventId: p.id,
    decision: "APPROVED",
    reason: "VERIFIED",
  };
  const [a, b] = await Promise.all([
    financeCommand(admin, body),
    financeCommand(admin, body),
  ]);
  expect(a.id).toBe(b.id);
  expect((await requestOnly(p.id)).id).toBe(a.id);
  const other = await freshConfirmer();
  const outcomes = await Promise.allSettled([
    confirmAs(adminConfirmer),
    confirmAs(other),
  ]);
  const statuses = outcomes.map((o) =>
    o.status === "fulfilled"
      ? o.value.status
      : (o.reason as { code?: string }).code,
  );
  expect(statuses.sort()).toEqual(["40001", "CONFIRMED"]);
  expect(await db.tuitionReview.count({ where: { eventId: p.id } })).toBe(1);
  expect(await trusted((c) => listPendingReviews(c))).toEqual([]);
});

it("BOUNDARY-07 правило ранних занятий: поздняя без ранней отклоняется, пакет решает по порядку дат", async () => {
  const en = await weeklyEnrollment();
  const early = await cmd(teacher, lessonOn(en, "2026-01-05"));
  const late = await cmd(teacher, lessonOn(en, "2026-01-12"));
  await expect(requestOnly(late.id)).rejects.toMatchObject({ status: 409 });
  await requestOnly(early.id);
  await requestOnly(late.id);
  expect((await confirmAs(adminConfirmer)).status).toBe("CONFIRMED");
  expect(await db.tuitionReview.count()).toBe(2);
  expect((await weekState()).estimate).toMatchObject({
    start: "2026-01-05",
    confirmed: 300000n,
  });
});

// Stage 2b (docs/FINANCE_RECEIPT_BOUNDARY_IMPLEMENTATION.md): the public application only
// requests bank receipt decisions; the trusted path confirms them with a fresh TOTP step
// bound to the displayed snapshot and settles credits in the database.
type ShownTransfers = Awaited<ReturnType<typeof listPendingTransfers>>;
type ShownRevisions = Awaited<ReturnType<typeof listPendingWeekRevisions>>;
async function confirmRevisionsAs(
  who: Confirmer,
  pick?: (all: ShownRevisions) => ShownRevisions,
) {
  return trusted(async (c) => {
    const all = await listPendingWeekRevisions(c);
    return confirmWeekRevisions(c, {
      actorEmail: who.email,
      code: totp(who.secret, await usableStep(who.email)),
      revisions: pick ? pick(all) : all,
    }).then(
      (r) => r.status,
      (e: { code?: string }) => e.code ?? "error",
    );
  });
}
const confirmTransfersAs = async (
  who: Confirmer,
  pick?: (all: ShownTransfers) => ShownTransfers,
) =>
  trusted(async (c) => {
    const all = await listPendingTransfers(c);
    return confirmTransfers(c, {
      actorEmail: who.email,
      code: totp(who.secret, await usableStep(who.email)),
      transfers: pick ? pick(all) : all,
    }).then(
      (r) => r.status,
      (e: { code?: string }) => e.code ?? "error",
    );
  });
// A 1 000 ₸ statement and a reported transfer of the given amount.
async function reportedTransfer(amountKzt = "1000") {
  await payment();
  const s = await issue();
  return { s, t: await transfer(s.id, amountKzt) };
}

it("RECEIPT-01 runtime не подтверждает поступление: нет INSERT поступлений, решений, кредитов по поступлению и зачётов", async () => {
  const { s, t } = await reportedTransfer();
  await requestReceipt(t.id);
  await asRuntime(async (r) => {
    for (const [sql, params] of [
      [
        `INSERT INTO "FinanceReceipt"(id,"transferId","bankReference","amountTiyn","actorId") VALUES($1,$2,'FORGED-0001',100000,$3)`,
        [randomUUID(), t.id, await adminId()],
      ],
      [
        `INSERT INTO "FinanceTransferDecision"(id,"transferId",decision,"actorId",reason) VALUES($1,$2,'APPROVED',$3,'BANK_RECEIPT')`,
        [randomUUID(), t.id, await adminId()],
      ],
      [
        `INSERT INTO "FinanceCredit"(id,"teacherId","amountTiyn","receiptId") VALUES($1,$2,100000,$3)`,
        [randomUUID(), teacherId, randomUUID()],
      ],
      [
        `INSERT INTO "FinanceAllocation"(id,"creditId","statementId","amountTiyn") VALUES($1,$2,$3,100000)`,
        [randomUUID(), randomUUID(), s.id],
      ],
      [
        `SELECT synyp_admin.confirm_transfers($1,'000000','[]'::jsonb)`,
        ["finance-admin@example.test"],
      ],
      ["SELECT * FROM synyp_admin.pending_transfer_requests()", []],
      ["SELECT * FROM synyp_admin.transfer_request", []],
      [
        `SELECT synyp_admin.transfer_snapshot($1,'APPROVED','BANK_RECEIPT','FORGED-0001')`,
        [t.id],
      ],
      [
        `SELECT * FROM synyp_admin.consume_finance_totp($1,'000000')`,
        ["finance-admin@example.test"],
      ],
    ] as const)
      expect(await sqlCode(r, sql, [...params])).toBe("42501");
    // Since migration 202611130004 the settlement runs only inside confirmations.
    expect(
      await sqlCode(r, "SELECT synyp_admin.settle_credits($1)", [teacherId]),
    ).toBe("42501");
  });
  const d = await data();
  expect(d.statements[0]!.dueTiyn).toBe(100000n);
  expect(d.pendingTransfers.get(t.id)).toBe("APPROVED");
  expect(await db.financeReceipt.count()).toBe(0);
});

it("RECEIPT-02 доверенный путь требует действующего ADMIN и свежего TOTP; запрос — только администратор с MFA", async () => {
  const { t } = await reportedTransfer();
  const noMfa = await newAdmin("finance-receipt-nomfa@example.test", false);
  for (const [h, status] of [
    [noMfa, 403],
    [teacher, 403],
    [parent, 403],
    [new Headers(), 401],
  ] as const)
    await expect(
      requestReceipt(t.id, "SYNTHETIC-001", h),
    ).rejects.toMatchObject({ status });
  await expect(requestReceipt(t.id, "SHORT")).rejects.toMatchObject({
    status: 400,
  });
  await requestReceipt(t.id);
  await trusted(async (c) => {
    const transfers = await listPendingTransfers(c);
    expect(transfers).toHaveLength(1);
    const attempt = (actorEmail: string, code: string) =>
      confirmTransfers(c, { actorEmail, code, transfers }).then(
        (r) => r.status,
        (e: { code?: string }) => e.code,
      );
    expect(await attempt("catalog-fixture@example.test", "123456")).toBe(
      "42501",
    );
    expect(await attempt("finance-receipt-nomfa@example.test", "123456")).toBe(
      "42501",
    );
    expect(await attempt(adminConfirmer.email, "000000")).toBe("DENIED");
    expect(await attempt(adminConfirmer.email, adminRecovery[0]!)).toBe(
      "DENIED",
    );
    for (const sql of [
      'SELECT * FROM public."FinanceTransfer"',
      `INSERT INTO public."FinanceReceipt"(id,"transferId","bankReference","amountTiyn","actorId") VALUES('x','y','FORGED-0001',1,'z')`,
      "SELECT synyp_admin.settle_credits('x')",
      "SELECT synyp_admin.request_transfer_review('x','APPROVED','BANK_RECEIPT','FORGED-0001','y')",
    ])
      expect(await sqlCode(c, sql)).toBe("42501");
  });
  expect(await db.financeReceipt.count()).toBe(0);
  const step = await usableStep(adminConfirmer.email);
  const code = totp(adminConfirmer.secret, step);
  expect(await confirmTransfersAs(adminConfirmer)).toBe("CONFIRMED");
  // The spent step confirms nothing else.
  const s2 = (await data()).statements[0]!;
  const t2 = await transfer(s2.id, "100");
  await requestReceipt(t2.id, "SYNTHETIC-002");
  expect(
    await trusted(
      async (c) =>
        (
          await confirmTransfers(c, {
            actorEmail: adminConfirmer.email,
            code,
            transfers: await listPendingTransfers(c),
          })
        ).status,
    ),
  ).toBe("DENIED");
  expect(await db.financeReceipt.count()).toBe(1);
});

it("RECEIPT-03 подтверждение связано со снимком: подменённый хеш, изменённый идентификатор и отменённая ведомость отклоняются", async () => {
  const { s, t } = await reportedTransfer();
  await requestReceipt(t.id, "SYNTHETIC-001");
  const shown = await trusted((c) => listPendingTransfers(c));
  expect(shown[0]!.snapshot).toMatchObject({
    kind: "TRANSFER_REVIEW",
    transferId: t.id,
    amountTiyn: "100000",
    statementId: s.id,
    statementAmountTiyn: "100000",
    statementCancelled: false,
    bankReference: "SYNTHETIC-001",
    creditTiyn: "100000",
    decision: "APPROVED",
  });
  expect(
    await confirmTransfersAs(adminConfirmer, (all) => [
      { ...all[0]!, snapshotHash: "f".repeat(64) },
    ]),
  ).toBe("40001");
  // The panel replaces the bank reference: the request shown before is closed.
  await requestReceipt(t.id, "SYNTHETIC-009");
  expect(await confirmTransfersAs(adminConfirmer, () => shown)).toBe("40001");
  // The statement is cancelled after the request: the snapshot no longer holds.
  await cancel(s.id);
  expect(await confirmTransfersAs(adminConfirmer)).toBe("40001");
  await expect(requestReceipt(t.id, "SYNTHETIC-010")).rejects.toMatchObject({
    status: 409,
  });
  expect(await db.financeReceipt.count()).toBe(0);
  expect(await db.financeTransferDecision.count()).toBe(0);
  expect(await db.financeCredit.count()).toBe(0);
});

it("RECEIPT-04 корректное подтверждение: поступление, кредит, решение, зачёт и аудит от имени подтвердившего администратора", async () => {
  const { s, t } = await reportedTransfer("1500");
  const requested = await requestReceipt(t.id, "SYNTHETIC-777");
  expect(await confirmTransfersAs(adminConfirmer)).toBe("CONFIRMED");
  const adminUser = await adminId();
  const receipt = await db.financeReceipt.findUniqueOrThrow({
    where: { transferId: t.id },
    include: { credit: { include: { allocations: true } } },
  });
  expect(receipt).toMatchObject({
    bankReference: "SYNTHETIC-777",
    amountTiyn: 150000n,
    actorId: adminUser,
  });
  expect(receipt.credit).toMatchObject({ teacherId, amountTiyn: 150000n });
  expect(
    receipt.credit!.allocations.map((a) => [a.statementId, a.amountTiyn]),
  ).toEqual([[s.id, 100000n]]);
  expect(
    await db.financeTransferDecision.findUniqueOrThrow({
      where: { transferId: t.id },
    }),
  ).toMatchObject({
    decision: "APPROVED",
    reason: "BANK_RECEIPT",
    actorId: adminUser,
  });
  const [request] = await db.$queryRaw<{ status: string; batch_id: string }[]>`
    SELECT status, batch_id FROM synyp_admin.transfer_request WHERE id = ${requested.id}`;
  const [batch] = await db.$queryRaw<{ kind: string; actor_id: string }[]>`
    SELECT kind, actor_id FROM synyp_admin.review_batch WHERE id = ${request!.batch_id}`;
  expect([request!.status, batch]).toEqual([
    "CONFIRMED",
    { kind: "TRANSFER_REVIEW", actor_id: adminUser },
  ]);
  expect(
    (
      await db.auditEvent.findMany({
        where: { action: { startsWith: "finance.transfer-" } },
        orderBy: { action: "asc" },
      })
    ).map((a) => [a.action, a.targetId === t.id]),
  ).toEqual([
    ["finance.transfer-batch.1", false],
    ["finance.transfer-confirmed.APPROVED.BANK_RECEIPT", true],
  ]);
  const d = await data();
  expect(d.statements[0]).toMatchObject({ paidTiyn: 100000n, dueTiyn: 0n });
  expect(d.creditTiyn).toBe(50000n);
  expect(d.pendingTransfers.size).toBe(0);
  await expect(requestReceipt(t.id, "SYNTHETIC-778")).rejects.toMatchObject({
    status: 409,
  });
});

it("RECEIPT-05 пакет одним кодом: два частичных перевода и отказ; повтор идентификатора отклоняется; история неизменна", async () => {
  const { s, t } = await reportedTransfer("400");
  const t2 = await transfer(s.id, "600");
  const t3 = await transfer(s.id, "250");
  await requestReceipt(t.id, "SYNTHETIC-A01");
  await expect(requestReceipt(t2.id, "SYNTHETIC-A01")).rejects.toMatchObject({
    status: 409,
  });
  await requestReceipt(t2.id, "SYNTHETIC-A02");
  await cmd(admin, {
    action: "review-transfer",
    transferId: t3.id,
    decision: "REJECTED",
    reason: "NOT_CONFIRMED",
    bankReference: "",
  });
  expect(await trusted((c) => listPendingTransfers(c))).toHaveLength(3);
  expect(await confirmTransfersAs(adminConfirmer)).toBe("CONFIRMED");
  const d = await data();
  expect(d.statements[0]).toMatchObject({ paidTiyn: 100000n, dueTiyn: 0n });
  expect(d.creditTiyn).toBe(0n);
  expect(await db.financeReceipt.count()).toBe(2);
  expect(
    (
      await db.financeTransferDecision.findMany({
        orderBy: { decision: "asc" },
      })
    ).map((x) => x.decision),
  ).toEqual(["APPROVED", "APPROVED", "REJECTED"]);
  // A used bank reference cannot be requested again for another transfer.
  await payment("2026-02");
  const next = await issue("2026-12");
  const t4 = await transfer(next.id, "100");
  await expect(requestReceipt(t4.id, "SYNTHETIC-A02")).rejects.toMatchObject({
    status: 409,
  });
  const owner = await sqlAs(process.env.FIXTURE_DATABASE_URL);
  try {
    for (const sql of [
      "UPDATE synyp_admin.transfer_request SET status='PENDING', closed_at=NULL, batch_id=NULL",
      "UPDATE synyp_admin.transfer_request SET bank_reference='SYNTHETIC-Z99' WHERE decision='APPROVED'",
      "DELETE FROM synyp_admin.transfer_request",
      "DELETE FROM synyp_admin.review_batch",
    ]) {
      await owner.query("BEGIN");
      expect(await sqlCode(owner, sql)).toBe("23514");
      await owner.query("ROLLBACK");
    }
  } finally {
    await owner.end();
  }
});

it("RECEIPT-06 повторы и конкуренция: тот же запрос идемпотентен, два подтверждения дают одно поступление; зачёт не дублируется", async () => {
  const { t } = await reportedTransfer("700");
  const body = {
    action: "review-transfer",
    requestId: randomUUID(),
    transferId: t.id,
    bankReference: "SYNTHETIC-C01",
    decision: "APPROVED",
    reason: "BANK_RECEIPT",
  };
  const [a, b] = await Promise.all([
    financeCommand(admin, body),
    financeCommand(admin, body),
  ]);
  expect(a.id).toBe(b.id);
  expect((await requestReceipt(t.id, "SYNTHETIC-C01")).id).toBe(a.id);
  const other = await freshConfirmer();
  const outcomes = await Promise.all([
    confirmTransfersAs(adminConfirmer),
    confirmTransfersAs(other),
  ]);
  expect(outcomes.sort()).toEqual(["40001", "CONFIRMED"]);
  expect(await db.financeReceipt.count()).toBe(1);
  expect(await db.financeAllocation.count()).toBe(1);
  // The settlement is deterministic: repeating it (as the owner) allocates nothing.
  for (let n = 0; n < 2; n++)
    expect(
      (
        await db.$queryRaw<
          { n: number }[]
        >`SELECT synyp_admin.settle_credits(${teacherId}) AS n`
      )[0]!.n,
    ).toBe(0);
  expect((await data()).statements[0]).toMatchObject({
    paidTiyn: 70000n,
    dueTiyn: 30000n,
  });
});

// Stage 2c (docs/FINANCE_STATEMENT_ACTION_BOUNDARY.md): closing a dispute and cancelling
// a statement are only requested by the public application; the trusted path confirms
// them with a fresh TOTP step bound to the displayed snapshot.
type ShownActions = Awaited<ReturnType<typeof listPendingStatementActions>>;
const confirmActionsAs = async (
  who: Confirmer,
  pick?: (all: ShownActions) => ShownActions,
) =>
  trusted(async (c) => {
    const all = await listPendingStatementActions(c);
    return confirmStatementActions(c, {
      actorEmail: who.email,
      code: totp(who.secret, await usableStep(who.email)),
      actions: pick ? pick(all) : all,
    }).then(
      (r) => r.status,
      (e: { code?: string }) => e.code ?? "error",
    );
  });
const dispute = (statementId: string) =>
  cmd(teacher, {
    action: "statement-action",
    statementId,
    kind: "DISPUTE",
    reason: "AMOUNT_DISAGREEMENT",
  });

it("ACTION-01 runtime не отменяет ведомость и не закрывает спор: решения, компенсации, снятие кредита и кредит отмены запрещены", async () => {
  await payment();
  const s = await issue();
  const lineId = (await db.financeLine.findFirstOrThrow()).id;
  await requestAction(s.id);
  await asRuntime(async (r) => {
    const admin1 = await adminId();
    for (const [sql, params] of [
      [
        `INSERT INTO "FinanceStatementAction"(id,"statementId",kind,"actorId",reason) VALUES($1,$2,'CANCEL',$3,'WRONG_PERIOD')`,
        [randomUUID(), s.id, admin1],
      ],
      [
        `INSERT INTO "FinanceStatementAction"(id,"statementId",kind,"actorId",reason) VALUES($1,$2,'RESOLVE',$3,'REVIEW_COMPLETED')`,
        [randomUUID(), s.id, admin1],
      ],
      [
        `INSERT INTO "FinanceCompensation"(id,"lineId","actionId","amountTiyn") VALUES($1,$2,$3,-100000)`,
        [randomUUID(), lineId, randomUUID()],
      ],
      [
        `INSERT INTO "FinanceCreditReversal"(id,"creditId","actionId","amountTiyn") VALUES($1,$2,$3,1)`,
        [randomUUID(), randomUUID(), randomUUID()],
      ],
      [
        `INSERT INTO "FinanceCredit"(id,"teacherId","amountTiyn","actionId") VALUES($1,$2,100000,$3)`,
        [randomUUID(), teacherId, randomUUID()],
      ],
      [
        `SELECT synyp_admin.confirm_statement_actions($1,'000000','[]'::jsonb)`,
        ["finance-admin@example.test"],
      ],
      ["SELECT * FROM synyp_admin.pending_statement_action_requests()", []],
      ["SELECT * FROM synyp_admin.statement_action_request", []],
      [
        `SELECT synyp_admin.statement_action_snapshot($1,'CANCEL','WRONG_PERIOD')`,
        [s.id],
      ],
    ] as const)
      expect(await sqlCode(r, sql, [...params])).toBe("42501");
    // Opening a dispute stays with the application role.
    await r.query("BEGIN");
    expect(
      await sqlCode(
        r,
        `INSERT INTO "FinanceStatementAction"(id,"statementId",kind,"actorId",reason) VALUES($1,$2,'DISPUTE',$3,'AMOUNT_DISAGREEMENT')`,
        [randomUUID(), s.id, teacherId],
      ),
    ).toBe("ok");
    await r.query("ROLLBACK");
  });
  const d = await data();
  expect(d.statements[0]).toMatchObject({ cancelled: false, dueTiyn: 100000n });
  expect(d.pendingActions.get(s.id)).toBe("CANCEL");
  expect(await db.financeStatementAction.count()).toBe(0);
});

it("ACTION-02 закрытие спора: запрос только от администратора с MFA и при открытом споре; подтверждение — свежим TOTP", async () => {
  await payment();
  const s = await issue();
  await expect(requestAction(s.id, "RESOLVE")).rejects.toMatchObject({
    status: 409,
  });
  await dispute(s.id);
  const noMfa = await newAdmin("finance-action-nomfa@example.test", false);
  for (const [h, status] of [
    [noMfa, 403],
    [teacher, 403],
    [parent, 403],
    [new Headers(), 401],
  ] as const)
    for (const kind of ["RESOLVE", "CANCEL"] as const)
      await expect(requestAction(s.id, kind, h)).rejects.toMatchObject({
        status,
      });
  await requestAction(s.id, "RESOLVE");
  await trusted(async (c) => {
    const actions = await listPendingStatementActions(c);
    expect(actions[0]!.snapshot).toMatchObject({
      kind: "STATEMENT_ACTION",
      action: "RESOLVE",
      disputed: true,
      compensationTiyn: "0",
      refundCreditTiyn: "0",
    });
    const attempt = (actorEmail: string, code: string) =>
      confirmStatementActions(c, { actorEmail, code, actions }).then(
        (r) => r.status,
        (e: { code?: string }) => e.code,
      );
    expect(await attempt("catalog-fixture@example.test", "123456")).toBe(
      "42501",
    );
    expect(await attempt(adminConfirmer.email, "000000")).toBe("DENIED");
    expect(await attempt(adminConfirmer.email, adminRecovery[0]!)).toBe(
      "DENIED",
    );
  });
  expect((await data()).statements[0]!.disputed).toBe(true);
  expect(await confirmActionsAs(adminConfirmer)).toBe("CONFIRMED");
  expect((await data()).statements[0]!.disputed).toBe(false);
  expect(
    await db.financeStatementAction.findFirstOrThrow({
      where: { kind: "RESOLVE" },
    }),
  ).toMatchObject({ actorId: await adminId(), reason: "REVIEW_COMPLETED" });
  // Nothing to resolve any more.
  await expect(requestAction(s.id, "RESOLVE")).rejects.toMatchObject({
    status: 409,
  });
});

it("ACTION-03 отмена связана со снимком: поступление после запроса меняет возврат в кредит и требует нового запроса", async () => {
  await payment();
  const s = await issue();
  const t = await transfer(s.id, "400");
  await requestAction(s.id);
  const shown = await trusted((c) => listPendingStatementActions(c));
  expect(shown[0]!.snapshot).toMatchObject({
    action: "CANCEL",
    statementAmountTiyn: "100000",
    lineCount: 1,
    paidTiyn: "0",
    compensationTiyn: "-100000",
    refundCreditTiyn: "0",
  });
  expect(
    await confirmActionsAs(adminConfirmer, (all) => [
      { ...all[0]!, snapshotHash: "f".repeat(64) },
    ]),
  ).toBe("40001");
  // 4 000 ₸ are received after the request: the shown snapshot no longer holds.
  await confirm(t.id);
  expect(await confirmActionsAs(adminConfirmer, () => shown)).toBe("40001");
  expect((await data()).statements[0]!.cancelled).toBe(false);
  await requestAction(s.id);
  const fresh = await trusted((c) => listPendingStatementActions(c));
  expect(fresh[0]!.snapshot).toMatchObject({
    paidTiyn: "40000",
    refundCreditTiyn: "40000",
  });
  expect(await confirmActionsAs(adminConfirmer)).toBe("CONFIRMED");
  const adminUser = await adminId();
  const action = await db.financeStatementAction.findFirstOrThrow({
    where: { kind: "CANCEL" },
    include: { compensations: true, credits: true },
  });
  expect(action).toMatchObject({ actorId: adminUser, reason: "WRONG_PERIOD" });
  expect(action.compensations.map((c) => c.amountTiyn)).toEqual([-100000n]);
  expect(action.credits.map((c) => c.amountTiyn)).toEqual([40000n]);
  const d = await data();
  expect(d.statements[0]).toMatchObject({ cancelled: true, dueTiyn: 0n });
  expect(d.creditTiyn).toBe(40000n);
  expect(d.pendingActions.size).toBe(0);
  expect(
    (
      await db.auditEvent.findMany({
        where: { action: { startsWith: "finance.statement-action-" } },
        orderBy: { action: "asc" },
      })
    ).map((a) => a.action),
  ).toEqual([
    "finance.statement-action-batch.1",
    "finance.statement-action-confirmed.CANCEL.WRONG_PERIOD",
  ]);
  // The commission is billable again and the returned credit pays the new statement.
  await issue("2026-12");
  const after = await data();
  expect(after.statements[0]).toMatchObject({
    amountTiyn: 100000n,
    paidTiyn: 40000n,
    dueTiyn: 60000n,
  });
  await expect(requestAction(s.id)).rejects.toMatchObject({ status: 409 });
});

it("ACTION-04 кредитовая ведомость, повторы и конкуренция: снятие кредита, одно решение, история неизменна", async () => {
  const p = await payment();
  const s = await issue();
  await confirm((await transfer(s.id, "1000")).id);
  await refund(p, "10000");
  const negative = await issue("2026-12");
  const body = {
    action: "statement-action",
    requestId: randomUUID(),
    statementId: negative.id,
    kind: "CANCEL",
    reason: "DUPLICATE_STATEMENT",
  };
  const [a, b] = await Promise.all([
    financeCommand(admin, body),
    financeCommand(admin, body),
  ]);
  expect(a.id).toBe(b.id);
  const shown = await trusted((c) => listPendingStatementActions(c));
  expect(shown[0]!.snapshot).toMatchObject({
    statementAmountTiyn: "-100000",
    compensationTiyn: "100000",
    creditReversalTiyn: "100000",
    refundCreditTiyn: "0",
  });
  const other = await freshConfirmer();
  const outcomes = await Promise.all([
    confirmActionsAs(adminConfirmer),
    confirmActionsAs(other),
  ]);
  expect(outcomes.sort()).toEqual(["40001", "CONFIRMED"]);
  expect(await db.financeStatementAction.count()).toBe(1);
  expect(
    (await db.financeCreditReversal.findMany()).map((r) => r.amountTiyn),
  ).toEqual([100000n]);
  expect((await data()).creditTiyn).toBe(0n);
  const owner = await sqlAs(process.env.FIXTURE_DATABASE_URL);
  try {
    for (const sql of [
      "UPDATE synyp_admin.statement_action_request SET status='PENDING', closed_at=NULL, batch_id=NULL",
      "UPDATE synyp_admin.statement_action_request SET reason='WRONG_PERIOD'",
      "DELETE FROM synyp_admin.statement_action_request",
    ]) {
      await owner.query("BEGIN");
      expect(await sqlCode(owner, sql)).toBe("23514");
      await owner.query("ROLLBACK");
    }
  } finally {
    await owner.end();
  }
});

// Stage 2d (docs/FINANCE_WEEK_REVISION_BOUNDARY.md): the public application only
// requests week revision decisions; the trusted path confirms them with a fresh TOTP
// step bound to the snapshot the database computed.
const requestRevisionSql = `SELECT synyp_admin.request_week_revision($1,$2,$3::bigint,$4::"FinanceDecision",$5,$6) AS id`;

it("WREV-01 runtime не принимает пересмотр: запись решения и подтверждение запрещены, запрос сверяется с журналом", async () => {
  await issuedThenEarlier();
  const c = await openCase();
  const actor = await adminId();
  await asRuntime(async (r) => {
    for (const [sql, params] of [
      [recordSql, recordArgs(c, actor)],
      [
        `SELECT synyp_admin.confirm_week_revisions($1,'000000','[]'::jsonb)`,
        ["finance-admin@example.test"],
      ],
      ["SELECT * FROM synyp_admin.pending_week_revision_requests()", []],
      ["SELECT * FROM synyp_admin.week_revision_request", []],
      [
        `SELECT synyp_admin.week_revision_snapshot($1,'APPROVED','LATE_DECLARATION_VERIFIED')`,
        [c.relationshipId],
      ],
      [requestRevisionSql, recordArgs(c, teacherId)],
    ] as const)
      expect(await sqlCode(r, sql, [...params])).toBe("42501");
    // A request must match the database's own calculation.
    expect(
      await sqlCode(
        r,
        requestRevisionSql,
        recordArgs(c, actor, { key: "f".repeat(64) }),
      ),
    ).toBe("40001");
    expect(
      await sqlCode(
        r,
        requestRevisionSql,
        recordArgs(c, actor, { billed: 0n }),
      ),
    ).toBe("40001");
    expect(
      await sqlCode(r, requestRevisionSql, [
        c.relationshipId,
        c.decisionKey,
        String(c.billedTiyn),
        "APPROVED",
        "NOT_CONFIRMED",
        actor,
      ]),
    ).toBe("22023");
  });
  expect(await db.commissionWeekRevision.count()).toBe(0);
  expect(await trusted((t) => listPendingWeekRevisions(t))).toEqual([]);
  await expect(issue("2026-12")).rejects.toMatchObject({ status: 409 });
});

it("WREV-02 снимок пересмотра совпадает с расчётом панели; подмена и новые данные после запроса отклоняются", async () => {
  const en = await issuedThenEarlier();
  const c = await openCase();
  await requestRevision(c);
  expect((await adminView()).pendingRevisions.get(c.relationshipId)).toEqual({
    decision: "APPROVED",
    decisionKey: c.decisionKey,
  });
  expect((await data()).pendingRevisions.size).toBe(0);
  const shown = await trusted((t) => listPendingWeekRevisions(t));
  expect(shown[0]!.snapshot).toMatchObject({
    kind: "WEEK_REVISION",
    relationshipId: c.relationshipId,
    sequence: 1,
    previousStart: c.fixedStart,
    previousEnd: c.fixedEnd,
    proposedStart: c.proposedStart,
    proposedEnd: c.proposedEnd,
    previousTargetTiyn: c.currentTiyn.toString(),
    proposedTargetTiyn: c.proposedTiyn.toString(),
    differenceTiyn: c.differenceTiyn.toString(),
    billedBeforeTiyn: c.billedTiyn.toString(),
    nextLineTiyn: c.nextLineTiyn.toString(),
    decisionKey: c.decisionKey,
    sourceCount: c.sources.length,
    lessons: [
      {
        date: "2026-01-06",
        netTiyn: "300000",
        previousWeek: false,
        proposedWeek: true,
      },
      {
        date: "2026-01-12",
        netTiyn: "300000",
        previousWeek: true,
        proposedWeek: true,
      },
      {
        date: "2026-01-14",
        netTiyn: "300000",
        previousWeek: true,
        proposedWeek: false,
      },
      {
        date: "2026-01-16",
        netTiyn: "300000",
        previousWeek: true,
        proposedWeek: false,
      },
    ],
  });
  expect(
    await confirmRevisionsAs(adminConfirmer, (all) => [
      { ...all[0]!, snapshotHash: "f".repeat(64) },
    ]),
  ).toBe("40001");
  // Another earlier lesson is approved after the request: the shown case is stale.
  await approveOn(en, ["2026-01-05"]);
  expect(await confirmRevisionsAs(adminConfirmer, () => shown)).toBe("40001");
  expect(await db.commissionWeekRevision.count()).toBe(0);
  await expect(requestRevision(c)).rejects.toMatchObject({ status: 409 });
  const fresh = await openCase();
  expect(fresh.proposedStart).toBe("2026-01-05");
  await requestRevision(fresh);
  expect(await confirmRevisionsAs(adminConfirmer)).toBe("CONFIRMED");
  expect(
    await db.commissionWeekRevision.findUniqueOrThrow({
      where: { decisionKey: fresh.decisionKey },
    }),
  ).toMatchObject({
    actorId: await adminId(),
    decision: "APPROVED",
    proposedTargetTiyn: fresh.proposedTiyn,
    billedBeforeTiyn: fresh.billedTiyn,
  });
  expect(await weekAudit()).toEqual(
    expect.arrayContaining([
      `finance.week.revision-approved.${fresh.fixedStart}.2026-01-05`,
      "finance.week.revision-batch.1",
    ]),
  );
  expect((await adminView()).pendingRevisions.size).toBe(0);
  await issue("2026-12");
  expect((await ledger()).at(-1)?.amount).toBe(fresh.nextLineTiyn);
  const owner = await sqlAs(process.env.FIXTURE_DATABASE_URL);
  try {
    for (const sql of [
      "UPDATE synyp_admin.week_revision_request SET status='PENDING', closed_at=NULL, batch_id=NULL",
      "DELETE FROM synyp_admin.week_revision_request",
    ]) {
      await owner.query("BEGIN");
      expect(await sqlCode(owner, sql)).toBe("23514");
      await owner.query("ROLLBACK");
    }
  } finally {
    await owner.end();
  }
});

it("WREV-03 отказ и подтверждение требуют TOTP: неверный и резервный код отклоняются, отказ записывается подтвердившим", async () => {
  await issuedThenEarlier();
  const c = await openCase();
  await requestRevision(c, "REJECTED");
  await trusted(async (t) => {
    const revisions = await listPendingWeekRevisions(t);
    expect(revisions[0]!.snapshot).toMatchObject({
      decision: "REJECTED",
      reason: "NOT_CONFIRMED",
      nextLineTiyn: "0",
    });
    const attempt = (actorEmail: string, code: string) =>
      confirmWeekRevisions(t, { actorEmail, code, revisions }).then(
        (r) => r.status,
        (e: { code?: string }) => e.code,
      );
    expect(await attempt("catalog-fixture@example.test", "123456")).toBe(
      "42501",
    );
    expect(await attempt(adminConfirmer.email, "000000")).toBe("DENIED");
    expect(await attempt(adminConfirmer.email, adminRecovery[0]!)).toBe(
      "DENIED",
    );
  });
  expect(await db.commissionWeekRevision.count()).toBe(0);
  expect(await confirmRevisionsAs(adminConfirmer)).toBe("CONFIRMED");
  expect(await db.commissionWeekRevision.findFirstOrThrow()).toMatchObject({
    decision: "REJECTED",
    actorId: await adminId(),
  });
  expect((await adminView()).anchorReviews).toEqual([]);
  await expect(issue("2026-12")).rejects.toMatchObject({ status: 409 });
});

// ---- Stage 2e: statements are issued only on the trusted path (migration 202611130004).
// The tool calculates the lines; `build` lets a test play a wrong or dishonest tool.
async function prepared(build?: typeof statementIssueSnapshot) {
  const prisma = issuePrisma(process.env.FINANCE_ADMIN_DATABASE_URL!);
  try {
    return await trusted((t) => prepareStatementIssues(t, prisma, build));
  } finally {
    await prisma.$disconnect();
  }
}
const forged =
  (change: (s: IssueSnapshot) => void): typeof statementIssueSnapshot =>
  async (prisma, request) => {
    const s = await statementIssueSnapshot(prisma, request);
    change(s);
    return s;
  };
const confirmIssuesAs = (
  who: Confirmer,
  issues: { requestId: string; snapshotHash: string }[],
  code?: string,
) =>
  trusted(async (t) =>
    confirmStatementIssues(t, {
      actorEmail: who.email,
      code: code ?? totp(who.secret, await usableStep(who.email)),
      issues,
    }).then(
      (r) => r.status,
      (e: { code?: string }) => e.code ?? "error",
    ),
  );
const issueRequests = () =>
  db.$queryRaw<
    {
      id: string;
      status: string;
      snapshot_hash: string | null;
      statement_id: string | null;
    }[]
  >`SELECT id, status, snapshot_hash, statement_id FROM synyp_admin.statement_issue_request ORDER BY requested_at, id`;
const requestIssueSql = `SELECT synyp_admin.request_statement_issue($1,$2,$3::bigint,$4::integer,$5) AS id`;

it("ISSUE-01 runtime не выпускает ведомость: нет записи ведомостей, строк, источников, кредитов и начала недели; запрос проверяется", async () => {
  const event = await payment();
  const actor = await adminId();
  const rel = (
    await db.tuitionEvent.findUniqueOrThrow({ where: { id: event } })
  ).relationshipId;
  await asRuntime(async (r) => {
    for (const [sql, params] of [
      [
        `INSERT INTO "FinanceStatement"(id,"teacherId","billingMonth","amountTiyn","issuedBy") VALUES ($1,$2,'2026-11',100000,$3)`,
        [randomUUID(), teacherId, actor],
      ],
      [
        `INSERT INTO "FinanceLine"(id,"statementId","relationshipId","serviceMonth","netTiyn","targetTiyn","previousTiyn","amountTiyn","rateBps","monthLimit") VALUES ($1,'x',$2,'2026-01',0,0,0,1,1000,3)`,
        [randomUUID(), rel],
      ],
      [
        `INSERT INTO "FinanceLineSource"("lineId","eventId") VALUES ('x',$1)`,
        [event],
      ],
      [
        `INSERT INTO "FinanceCredit"(id,"teacherId","amountTiyn","statementId") VALUES ($1,$2,1,'x')`,
        [randomUUID(), teacherId],
      ],
      [
        `UPDATE "ParentGroupRelationship" SET "weekStart"='2026-01-01' WHERE "id"=$1`,
        [rel],
      ],
      [
        `SELECT synyp_admin.confirm_statement_issues($1,'000000','[]'::jsonb)`,
        ["finance-admin@example.test"],
      ],
      [`SELECT synyp_admin.prepare_statement_issue('x','{}'::jsonb)`, []],
      ["SELECT * FROM synyp_admin.pending_statement_issue_requests()", []],
      ["SELECT * FROM synyp_admin.statement_issue_request", []],
      [
        `SELECT synyp_admin.statement_line_expectation($1,$2,'2026-01')`,
        [teacherId, rel],
      ],
      [
        `SELECT synyp_admin.statement_issue_check('x',$1,'2026-11',1,1,'{}'::jsonb)`,
        [teacherId],
      ],
      // A request must come from an administrator.
      [requestIssueSql, [teacherId, "2026-11", "100000", 1, teacherId]],
    ] as const)
      expect(await sqlCode(r, sql, [...params])).toBe("42501");
    for (const [params, code] of [
      [[teacherId, "2026-13", "100000", 1, actor], "22023"],
      [[teacherId, "2026-11", "100000", 0, actor], "22023"],
      [[actor, "2026-11", "100000", 1, actor], "23514"],
    ] as const)
      expect(await sqlCode(r, requestIssueSql, [...params])).toBe(code);
  });
  // The guard triggers are a second line: even a role that were granted the write
  // privilege by mistake is refused (the grants roll back with the transaction).
  const owner = await sqlAs(writerUrl);
  try {
    for (const [grant, sql, params] of [
      [
        `GRANT INSERT ON "FinanceStatement" TO synyp_runtime`,
        `INSERT INTO "FinanceStatement"(id,"teacherId","billingMonth","amountTiyn","issuedBy") VALUES ($1,$2,'2026-11',0,$3)`,
        [randomUUID(), teacherId, actor],
      ],
      [
        `GRANT UPDATE ON "ParentGroupRelationship" TO synyp_runtime`,
        `UPDATE "ParentGroupRelationship" SET "weekStart"='2026-01-01' WHERE "id"=$1`,
        [rel],
      ],
    ] as const) {
      await owner.query("BEGIN");
      await owner.query(grant);
      await owner.query("SET LOCAL ROLE synyp_runtime");
      const refusal = await owner.query(sql, [...params]).then(
        () => ({ code: "ok", message: "" }),
        (e: { code?: string; message: string }) => e,
      );
      await owner.query("ROLLBACK");
      expect(refusal.code).toBe("42501");
      expect(refusal.message).toMatch(/only by (a confirmed|an issued)/);
    }
  } finally {
    await owner.end();
  }
  expect(await db.financeStatement.count()).toBe(0);
  expect(await issueRequests()).toEqual([]);
  // An unreviewed declaration and a month that is not later block the request too.
  await issue("2026-11");
  await declare("2026-02", "5000");
  await asRuntime(async (r) => {
    expect(
      await sqlCode(r, requestIssueSql, [teacherId, "2026-12", "1", 1, actor]),
    ).toBe("23514");
  });
  await review(
    (await db.tuitionEvent.findFirstOrThrow({ where: { review: null } })).id,
  );
  await asRuntime(async (r) => {
    expect(
      await sqlCode(r, requestIssueSql, [teacherId, "2026-11", "1", 1, actor]),
    ).toBe("23514");
  });
});

it("ISSUE-02 снимок ведомости считается инструментом и сверяется базой построчно; подмена, чужой хеш и новые данные отклоняются", async () => {
  await payment("2026-01", "10000");
  await payment("2026-02", "20000");
  const requested = await requestIssue();
  expect((await requestIssue()).id).toBe(requested.id);
  expect((await adminView()).pendingIssue).toEqual({
    billingMonth: "2026-11",
    expectedTotalTiyn: 300000n,
    expectedLines: 2,
  });
  expect((await data()).pendingIssue).toBeNull();
  expect(await db.financeStatement.count()).toBe(0);
  // A wrong or dishonest calculation never reaches the confirmation step.
  const total = (s: IssueSnapshot) =>
    (s.totalTiyn = String(
      s.lines.reduce((v, l) => v + BigInt(l.amountTiyn), 0n),
    ));
  for (const [change, reason] of [
    [
      (s: IssueSnapshot) => {
        s.lines[0]!.amountTiyn = "1";
        total(s);
      },
      /differs from the ledger/,
    ],
    [
      (s: IssueSnapshot) => {
        s.lines[0]!.previousTiyn = "100000";
        s.lines[0]!.amountTiyn = "0";
        s.lines[1]!.targetTiyn = "300000";
        s.lines[1]!.amountTiyn = "300000";
      },
      /differs from the ledger/,
    ],
    [
      (s: IssueSnapshot) => void (s.lines[0]!.eventIds = []),
      /differs from the ledger/,
    ],
    [
      (s: IssueSnapshot) => void (s.lines[0]!.rateBps = 1),
      /differs from the ledger/,
    ],
    [
      (s: IssueSnapshot) => void (s.lines[0]!.serviceMonth = "2026-03"),
      /no declarations/,
    ],
    [
      (s: IssueSnapshot) => {
        s.lines.pop();
        total(s);
      },
      /changed after the request/,
    ],
    [(s: IssueSnapshot) => void s.lines.push(s.lines[0]!), /repeats a line/],
    [
      (s: IssueSnapshot) => void (s.totalTiyn = "1"),
      /total differs from its lines/,
    ],
    [
      (s: IssueSnapshot) => void (s.billingMonth = "2026-12"),
      /does not describe request/,
    ],
    [
      (s: IssueSnapshot) => void Object.assign(s, { note: "неучтённое поле" }),
      /does not describe request/,
    ],
  ] as const) {
    const { ready, refused } = await prepared(forged(change));
    expect(ready).toEqual([]);
    expect(refused.map((r) => r.reason)).toEqual([
      expect.stringMatching(reason),
    ]);
  }
  expect((await issueRequests())[0]).toMatchObject({
    status: "PENDING",
    snapshot_hash: null,
  });
  // The honest calculation equals the panel preview and is stored with its hash.
  const { ready, refused } = await prepared();
  expect(refused).toEqual([]);
  const preview = (await adminView()).preview;
  expect(ready[0]!.snapshot).toMatchObject({
    kind: "STATEMENT_ISSUE",
    requestId: requested.id,
    teacherId,
    billingMonth: "2026-11",
    totalTiyn: "300000",
  });
  expect(
    ready[0]!.snapshot.lines.map((l) => [
      l.serviceMonth,
      l.netTiyn,
      l.targetTiyn,
      l.previousTiyn,
      l.amountTiyn,
      l.qualifyingPosition,
    ]),
  ).toEqual(
    preview.map((l) => [
      l.serviceMonth,
      String(l.netTiyn),
      String(l.targetTiyn),
      String(l.previousTiyn),
      String(l.amountTiyn),
      l.qualifyingPosition,
    ]),
  );
  expect((await issueRequests())[0]!.snapshot_hash).toBe(
    ready[0]!.snapshotHash,
  );
  // Another hash than the stored one is refused.
  expect(
    await confirmIssuesAs(adminConfirmer, [
      { requestId: requested.id, snapshotHash: "0".repeat(64) },
    ]),
  ).toBe("40001");
  // New data after the display: the stored snapshot no longer equals the ledger.
  await payment("2026-03", "5000");
  expect(await confirmIssuesAs(adminConfirmer, ready)).toBe("40001");
  expect(await db.financeStatement.count()).toBe(0);
  expect((await prepared()).refused.map((r) => r.reason)).toEqual([
    expect.stringMatching(/changed after the request/),
  ]);
  // A new request supersedes the stale one; the statement is issued by the confirmer.
  const again = await requestIssue();
  expect(again.id).not.toBe(requested.id);
  const fresh = (await prepared()).ready;
  expect(fresh.map((r) => r.requestId)).toEqual([again.id]);
  expect(await confirmIssuesAs(adminConfirmer, fresh)).toBe("CONFIRMED");
  const bill = await db.financeStatement.findFirstOrThrow({
    include: { lines: { include: { sources: true } } },
  });
  expect(bill).toMatchObject({
    teacherId,
    billingMonth: "2026-11",
    amountTiyn: 350000n,
    issuedBy: await adminId(),
  });
  expect(
    bill.lines
      .map((l) => [l.serviceMonth, l.amountTiyn, l.sources.length])
      .sort(),
  ).toEqual([
    ["2026-01", 100000n, 3],
    ["2026-02", 200000n, 3],
    ["2026-03", 50000n, 3],
  ]);
  expect(await issueRequests()).toMatchObject([
    { id: requested.id, status: "SUPERSEDED", statement_id: null },
    { id: again.id, status: "CONFIRMED", statement_id: bill.id },
  ]);
  expect(
    await db.auditEvent.findFirstOrThrow({
      where: { action: "finance.statement.issued.2026-11" },
    }),
  ).toMatchObject({ actorId: await adminId(), targetId: bill.id });
  expect((await adminView()).pendingIssue).toBeNull();
  // History is immutable even for the owner; a confirmed request is not issued twice.
  const owner = await sqlAs(writerUrl);
  try {
    for (const sql of [
      `UPDATE synyp_admin.statement_issue_request SET expected_total = 1`,
      `UPDATE synyp_admin.statement_issue_request SET snapshot = '{}'::jsonb WHERE status = 'CONFIRMED'`,
      `DELETE FROM synyp_admin.statement_issue_request`,
    ])
      expect(await sqlCode(owner, sql)).toBe("23514");
    expect(
      (
        await owner.query(
          `SELECT kind FROM synyp_admin.review_batch ORDER BY confirmed_at DESC LIMIT 1`,
        )
      ).rows[0].kind,
    ).toBe("STATEMENT_ISSUE");
  } finally {
    await owner.end();
  }
  expect(await confirmIssuesAs(await freshConfirmer(), fresh)).toBe("40001");
  expect(await db.financeStatement.count()).toBe(1);
});

it("ISSUE-03 выпуск требует действующего ADMIN и свежего TOTP: неверный, резервный и повторный код отклоняются", async () => {
  await payment();
  await requestIssue();
  const { ready } = await prepared();
  expect(ready).toHaveLength(1);
  // Preparing is not issuing: nothing is written without the code.
  expect(await db.financeStatement.count()).toBe(0);
  expect(
    await confirmIssuesAs(
      { email: "catalog-fixture@example.test", secret: "A".repeat(32) },
      ready,
      "123456",
    ),
  ).toBe("42501");
  expect(await confirmIssuesAs(adminConfirmer, ready, "000000")).toBe("DENIED");
  expect(await confirmIssuesAs(adminConfirmer, ready, adminRecovery[0]!)).toBe(
    "DENIED",
  );
  expect(await db.financeStatement.count()).toBe(0);
  const step = await usableStep(adminConfirmer.email);
  const code = totp(adminConfirmer.secret, step);
  expect(await confirmIssuesAs(adminConfirmer, ready, code)).toBe("CONFIRMED");
  expect(await db.financeStatement.count()).toBe(1);
  // The spent step issues nothing else.
  await payment("2026-02", "20000");
  await requestIssue("2026-12");
  const next = (await prepared()).ready;
  expect(await confirmIssuesAs(adminConfirmer, next, code)).toBe("DENIED");
  expect(await db.financeStatement.count()).toBe(1);
  expect(await confirmIssuesAs(await freshConfirmer(), next)).toBe("CONFIRMED");
  expect(
    (await data()).statements.map((s) => [s.billingMonth, s.amountTiyn]),
  ).toEqual([
    ["2026-12", 200000n],
    ["2026-11", 100000n],
  ]);
});

it("ISSUE-04 недельная комиссия: база сама пересчитывает неделю; незавершённая неделя и чужое начало отклоняются; начало закрепляет подтверждение", async () => {
  const en = await weeklyEnrollment();
  await approveOn(en, ["2026-01-12", "2026-01-14", "2026-01-16"]);
  const rel = await db.parentGroupRelationship.findFirstOrThrow({
    where: { groupId, tariff: "ONE_WEEK_LESSON_VALUE" },
  });
  expect(rel.weekStart).toBeNull();
  await requestIssue();
  for (const [change, reason] of [
    [
      (s: IssueSnapshot) => void (s.lines[0]!.weekStart = "2026-01-14"),
      /differs from the ledger/,
    ],
    [
      (s: IssueSnapshot) => {
        s.lines[0]!.serviceMonth = "2026-02";
      },
      /belongs to another month/,
    ],
    [
      (s: IssueSnapshot) => {
        s.lines[0]!.netTiyn = s.lines[0]!.targetTiyn = "600000";
        s.lines[0]!.amountTiyn = s.totalTiyn = "600000";
      },
      /differs from the ledger/,
    ],
  ] as const)
    expect(
      (await prepared(forged(change))).refused.map((r) => r.reason),
    ).toEqual([expect.stringMatching(reason)]);
  const { ready } = await prepared();
  expect(ready[0]!.snapshot.lines).toMatchObject([
    {
      relationshipId: rel.id,
      serviceMonth: "2026-01",
      tariff: "ONE_WEEK_LESSON_VALUE",
      targetTiyn: "900000",
      previousTiyn: "0",
      amountTiyn: "900000",
      weekStart: "2026-01-12",
    },
  ]);
  expect(await confirmIssuesAs(adminConfirmer, ready)).toBe("CONFIRMED");
  expect((await weekState()).fixed).toBe("2026-01-12");
  expect(
    await db.auditEvent.findFirstOrThrow({
      where: { action: "finance.week.start-fixed.2026-01-12" },
    }),
  ).toMatchObject({ actorId: await adminId(), targetId: rel.id });
  // A week that is not over: the application offers no line, and a tool that claims
  // one is refused by the database's own clock.
  const second = await weeklyEnrollment("demo-lesson-4");
  const other = await db.parentGroupRelationship.findFirstOrThrow({
    where: { groupId },
  });
  expect(other.id).not.toBe(rel.id);
  const today = localLessonDate(new Date(), other.agreedTimezone!);
  const paid = await cmd(teacher, lessonOn(second, today));
  await review(paid.id);
  await expect(requestIssue("2027-01")).rejects.toMatchObject({ status: 409 });
  await asRuntime(async (r) => {
    await r.query(requestIssueSql, [
      teacherId,
      "2027-01",
      "300000",
      1,
      await adminId(),
    ]);
  });
  const claimed = await prepared(async (_prisma, request) => ({
    kind: "STATEMENT_ISSUE",
    ...request,
    totalTiyn: "300000",
    lines: [
      {
        relationshipId: other.id,
        serviceMonth: today.slice(0, 7),
        tariff: "ONE_WEEK_LESSON_VALUE",
        netTiyn: "300000",
        targetTiyn: "300000",
        previousTiyn: "0",
        amountTiyn: "300000",
        rateBps: 0,
        monthLimit: 1,
        qualifyingPosition: null,
        weekStart: today,
        eventIds: [paid.id],
      },
    ],
  }));
  expect(claimed.ready).toEqual([]);
  expect(claimed.refused.map((r) => r.reason)).toEqual([
    expect.stringMatching(/is not over/),
  ]);
  expect(await db.financeStatement.count()).toBe(1);
  expect(
    (
      await db.parentGroupRelationship.findUniqueOrThrow({
        where: { id: other.id },
      })
    ).weekStart,
  ).toBeNull();
});

it("ISSUE-05 роль доверенного пути читает только журнал комиссий и ничего не пишет напрямую", async () => {
  const event = await payment();
  await trusted(async (c) => {
    for (const sql of [
      'SELECT count(*) FROM public."TuitionEvent"',
      'SELECT count(*) FROM public."TuitionReview"',
      'SELECT count(*) FROM public."FinanceLine"',
      'SELECT "id","teacherId" FROM public."Group"',
      'SELECT "id","relationshipId" FROM public."Enrollment"',
    ])
      expect(await sqlCode(c, sql)).toBe("ok");
    for (const sql of [
      'SELECT * FROM public."User"',
      'SELECT * FROM public."Session"',
      'SELECT * FROM public."Account"',
      'SELECT * FROM public."Group"',
      'SELECT * FROM public."Enrollment"',
      'SELECT * FROM public."FinanceTransfer"',
      'SELECT * FROM public."AuditEvent"',
      "SELECT * FROM synyp_admin.mfa_factor",
      "SELECT * FROM synyp_admin.statement_issue_request",
      `UPDATE public."TuitionEvent" SET "amountTiyn" = 1`,
      `DELETE FROM public."TuitionReview"`,
      `INSERT INTO public."FinanceStatement"(id,"teacherId","billingMonth","amountTiyn","issuedBy") VALUES ('x','y','2026-11',0,'z')`,
      `UPDATE public."ParentGroupRelationship" SET "weekStart" = '2026-01-01'`,
      `SELECT synyp_admin.request_statement_issue('x','2026-11',1,1,'y')`,
      `SELECT synyp_admin.settle_credits('x')`,
      `SELECT synyp_admin.statement_issue_check('x','y','2026-11',1,1,'{}'::jsonb)`,
      `SELECT synyp_admin.consume_finance_totp('finance-admin@example.test','000000')`,
    ])
      expect(await sqlCode(c, sql)).toBe("42501");
    // Without a pending request nothing can be prepared.
    expect(
      await sqlCode(
        c,
        `SELECT synyp_admin.prepare_statement_issue($1,'{}'::jsonb)`,
        [randomUUID()],
      ),
    ).toBe("40001");
  });
  expect(
    await db.tuitionEvent.findUniqueOrThrow({ where: { id: event } }),
  ).toMatchObject({ amountTiyn: 1000000n });
});

// ---- One TOTP code for all decision kinds (migration 202611130005).
async function allPending() {
  const prisma = issuePrisma(process.env.FINANCE_ADMIN_DATABASE_URL!);
  try {
    return await trusted((t) => listAllPending(t, prisma));
  } finally {
    await prisma.$disconnect();
  }
}
const confirmAllAs = (
  who: Confirmer,
  items: Awaited<ReturnType<typeof allPending>>["items"],
  code: string,
) =>
  trusted((t) =>
    confirmAll(t, { actorEmail: who.email, code, items }).then(
      (r) => r.status,
      (e: { code?: string }) => e.code ?? "error",
    ),
  );
// Another synthetic administrator with a fresh step, so that no test waits 30 s.
const confirmAllWithFresh = async (
  items: Awaited<ReturnType<typeof allPending>>["items"],
) => {
  const who = await freshConfirmer();
  return confirmAllAs(
    who,
    items,
    totp(who.secret, await usableStep(who.email)),
  );
};

it("COMBINED-01 один код подтверждает решения разных видов; шаг расходуется один раз, пакет и его части записаны", async () => {
  await payment("2026-01", "10000");
  const first = await issue("2026-11");
  const t = await transfer(first.id, "1000");
  await requestReceipt(t.id, "SYNTHETIC-ALL-01");
  await payment("2026-02", "20000");
  await requestIssue("2026-12");
  const { items, refused, deferred } = await allPending();
  expect({ refused, deferred }).toEqual({ refused: [], deferred: [] });
  expect(items.map((i) => i.kind)).toEqual(["transfers", "issues"]);
  expect(await db.financeReceipt.count()).toBe(0);
  const step = await usableStep(adminConfirmer.email);
  const code = totp(adminConfirmer.secret, step);
  expect(await confirmAllAs(adminConfirmer, items, code)).toBe("CONFIRMED");
  expect(await db.financeReceipt.count()).toBe(1);
  expect(
    (await data()).statements.map((s) => [
      s.billingMonth,
      s.amountTiyn,
      s.paidTiyn,
    ]),
  ).toEqual([
    ["2026-12", 200000n, 0n],
    ["2026-11", 100000n, 100000n],
  ]);
  const actor = await adminId();
  const owner = await sqlAs(writerUrl);
  try {
    // Both parts were confirmed with the same single step of the same administrator.
    expect(
      (
        await owner.query(
          `SELECT kind, totp_step::text AS step FROM synyp_admin.review_batch WHERE actor_id = $1 ORDER BY kind`,
          [actor],
        )
      ).rows,
    ).toEqual([
      { kind: "STATEMENT_ISSUE", step: String(step) },
      { kind: "TRANSFER_REVIEW", step: String(step) },
    ]);
    const combined = (
      await owner.query(
        `SELECT totp_step::text AS step, items, children FROM synyp_admin.combined_batch WHERE actor_id = $1`,
        [actor],
      )
    ).rows;
    expect(combined).toHaveLength(1);
    expect(combined[0].step).toBe(String(step));
    expect(Object.keys(combined[0].children).sort()).toEqual([
      "issues",
      "transfers",
    ]);
    expect(combined[0].items).toEqual({
      transfers: [
        {
          requestId: items[0]!.pending.requestId,
          snapshotHash: items[0]!.pending.snapshotHash,
        },
      ],
      issues: [
        {
          requestId: items[1]!.pending.requestId,
          snapshotHash: items[1]!.pending.snapshotHash,
        },
      ],
    });
    // No grant outlives its transaction; the combined batch is append-only.
    expect(
      (
        await owner.query(
          `SELECT count(*)::int AS n FROM synyp_admin.batch_grant`,
        )
      ).rows[0].n,
    ).toBe(0);
    for (const sql of [
      "UPDATE synyp_admin.combined_batch SET totp_step = 0",
      "DELETE FROM synyp_admin.combined_batch",
    ])
      expect(await sqlCode(owner, sql)).toBe("23514");
  } finally {
    await owner.end();
  }
  expect(
    await db.auditEvent.findFirstOrThrow({
      where: { action: "finance.combined-batch.2" },
    }),
  ).toMatchObject({ actorId: actor });
  // The spent step confirms nothing else, and a made-up grant is a failed attempt.
  const d = await declare("2026-03", "5000");
  await cmd(admin, {
    action: "review",
    eventId: d.id,
    decision: "APPROVED",
    reason: "VERIFIED",
  });
  const next = (await allPending()).items;
  expect(next.map((i) => i.kind)).toEqual(["reviews"]);
  expect(await confirmAllAs(adminConfirmer, next, code)).toBe("DENIED");
  expect(
    await confirmAllAs(adminConfirmer, next, "grant:" + "a".repeat(64)),
  ).toBe("DENIED");
  expect(await db.tuitionReview.count({ where: { eventId: d.id } })).toBe(0);
  expect(await confirmAllWithFresh(next)).toBe("CONFIRMED");
  expect(await db.tuitionReview.count({ where: { eventId: d.id } })).toBe(1);
});

it("COMBINED-02 выпуск ждёт других решений преподавателя; при изменившихся данных пакет откатывается целиком", async () => {
  await payment("2026-01", "10000");
  const first = await issue("2026-11");
  await cmd(teacher, {
    action: "statement-action",
    statementId: first.id,
    kind: "DISPUTE",
    reason: "AMOUNT_DISAGREEMENT",
  });
  await requestAction(first.id, "RESOLVE");
  await payment("2026-02", "20000");
  await requestIssue("2026-12");
  // The statement of a teacher with another pending decision is shown after it.
  const busy = await allPending();
  expect(busy.items.map((i) => i.kind)).toEqual(["actions"]);
  expect(busy.deferred.map((r) => r.billingMonth)).toEqual(["2026-12"]);
  expect(await confirmAllWithFresh(busy.items)).toBe("CONFIRMED");
  expect((await data()).statements[0]!.disputed).toBe(false);
  const free = await allPending();
  expect(free.items.map((i) => i.kind)).toEqual(["issues"]);
  expect(await confirmAllWithFresh(free.items)).toBe("CONFIRMED");
  // Atomic: a stale statement refuses the whole batch, the receipt is not written either.
  const second = await db.financeStatement.findFirstOrThrow({
    where: { billingMonth: "2026-12" },
  });
  const t = await transfer(second.id, "2000");
  await requestReceipt(t.id, "SYNTHETIC-ALL-02");
  await payment("2026-03", "5000");
  await requestIssue("2027-01");
  const shown = (await allPending()).items;
  expect(shown.map((i) => i.kind)).toEqual(["transfers", "issues"]);
  await payment("2026-04", "5000");
  expect(await confirmAllWithFresh(shown)).toBe("40001");
  expect(await db.financeReceipt.count()).toBe(0);
  expect(await db.financeStatement.count()).toBe(2);
  // After a new request the same two decisions go through together.
  await requestIssue("2027-01");
  const again = await allPending();
  expect(again.refused).toEqual([]);
  expect(again.items.map((i) => i.kind)).toEqual(["transfers", "issues"]);
  expect(await confirmAllWithFresh(again.items)).toBe("CONFIRMED");
  expect(await db.financeReceipt.count()).toBe(1);
  expect(
    (await data()).statements.map((s) => [s.billingMonth, s.amountTiyn]),
  ).toEqual([
    // March qualifies (500 ₸); April is the fourth paid month and bills nothing.
    ["2027-01", 50000n],
    ["2026-12", 200000n],
    ["2026-11", 100000n],
  ]);
});

it("COMBINED-03 общий пакет: runtime его не вызывает, разрешение шага недоступно, неверный состав, чужой и резервный код отклоняются", async () => {
  await payment();
  const bill = await issue();
  await requestReceipt(
    (await transfer(bill.id, "1000")).id,
    "SYNTHETIC-ALL-03",
  );
  const { items } = await allPending();
  const grouped = JSON.stringify({
    transfers: items.map((i) => ({
      requestId: i.pending.requestId,
      snapshotHash: i.pending.snapshotHash,
    })),
  });
  await asRuntime(async (r) => {
    for (const sql of [
      `SELECT synyp_admin.confirm_all('finance-admin@example.test','000000','{}'::jsonb)`,
      "SELECT * FROM synyp_admin.batch_grant",
      "SELECT * FROM synyp_admin.combined_batch",
    ])
      expect(await sqlCode(r, sql)).toBe("42501");
  });
  await trusted(async (c) => {
    for (const sql of [
      "SELECT * FROM synyp_admin.batch_grant",
      `INSERT INTO synyp_admin.batch_grant VALUES (txid_current(), 'x', 1, '${"a".repeat(64)}')`,
      "SELECT * FROM synyp_admin.combined_batch",
    ])
      expect(await sqlCode(c, sql)).toBe("42501");
    for (const bad of [
      "[]",
      '{"other": []}',
      '{"transfers": []}',
      '{"transfers": {}}',
    ])
      expect(
        await sqlCode(
          c,
          "SELECT synyp_admin.confirm_all($1, '123456', $2::jsonb)",
          [adminConfirmer.email, bad],
        ),
      ).toBe("22023");
    expect(
      await sqlCode(
        c,
        "SELECT synyp_admin.confirm_all($1, '123456', $2::jsonb)",
        ["catalog-fixture@example.test", grouped],
      ),
    ).toBe("42501");
    // A grant token is never accepted outside confirm_all(), not even by a kind function.
    expect(
      (
        await c.query(
          "SELECT synyp_admin.confirm_transfers($1, $2, $3::jsonb) AS r",
          [adminConfirmer.email, "grant:" + "b".repeat(64), grouped],
        )
      ).rows[0].r,
    ).toBe("DENIED");
  });
  expect(await confirmAllAs(adminConfirmer, items, adminRecovery[0]!)).toBe(
    "DENIED",
  );
  expect(await confirmAllAs(adminConfirmer, items, "000000")).toBe("DENIED");
  expect(await db.financeReceipt.count()).toBe(0);
  expect(await confirmAllWithFresh(items)).toBe("CONFIRMED");
  expect(await db.financeReceipt.count()).toBe(1);
});

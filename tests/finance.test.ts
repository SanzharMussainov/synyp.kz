import { enrollTestAdmin } from "./mfa-helper";
import { beforeAll, beforeEach, afterAll, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "./fixture-db";
import { createCatalogFixture } from "../scripts/catalog-fixture";
import { hashPassword } from "@/modules/auth/password";
import { handleAuth } from "@/modules/auth/http";
import { applicationCommand } from "@/modules/applications/service";
import { financeCommand, financeData } from "@/modules/finance/service";
import { exportStatement, handleFinance } from "@/modules/finance/http";
import { parseMoney, calculate, money } from "@/modules/finance/calculation";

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
        phone: "+70000000001",
        emailVerified: true,
        role,
      },
    });
    const h = await login(u.id, email);
    if (role === "ADMIN") {
      admin = h;
      await enrollTestAdmin(h);
    } else if (role === "PARENT") parent = h;
    else outsider = h;
  }
  const g = await db.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-2" },
  });
  groupId = g.id;
  revisionId = g.publishedRevisionId!;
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
const review = (eventId: string, decision = "APPROVED") =>
  cmd(admin, {
    action: "review",
    eventId,
    decision,
    reason: decision === "APPROVED" ? "VERIFIED" : "NOT_CONFIRMED",
  });
async function payment(month = "2026-01", amount = "10000") {
  const p = await declare(month, amount);
  await review(p.id);
  return p.id;
}
const issue = (billingMonth = "2026-11") =>
  cmd(admin, { action: "issue", teacherId, billingMonth });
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
const confirm = (transferId: string, bankReference = "SYNTHETIC-001") =>
  cmd(admin, {
    action: "review-transfer",
    transferId,
    bankReference,
    decision: "APPROVED",
    reason: "BANK_RECEIPT",
  });
const cancel = (statementId: string) =>
  cmd(admin, {
    action: "statement-action",
    statementId,
    kind: "CANCEL",
    reason: "WRONG_PERIOD",
  });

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
  const before = await db.financeLine.findMany({
    where: { statementId: s.id },
  });
  await payment("2026-01", "20000");
  await issue("2026-12");
  expect((await data()).statements[0]!.amountTiyn).toBe(100000n);
  expect(
    await db.financeLine.findMany({ where: { statementId: s.id } }),
  ).toEqual(before);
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
  await cmd(admin, {
    action: "statement-action",
    statementId: s.id,
    kind: "RESOLVE",
    reason: "REVIEW_COMPLETED",
  });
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

it("одновременные выпуск и возврат дают согласованный итог независимо от порядка", async () => {
  const p = await payment();
  const [bill, r] = await Promise.allSettled([
    issue(),
    cmd(teacher, {
      action: "refund",
      originalId: p,
      amountKzt: "2000",
      reason: "REFUND_TO_PARENT",
    }),
  ]);
  if (r.status !== "fulfilled") throw r.reason;
  await review(r.value.id);
  if (bill.status === "rejected")
    expect(bill.reason).toMatchObject({ status: 409 });
  await issue(bill.status === "fulfilled" ? "2026-12" : "2026-11");
  const d = await data();
  expect(d.statements.reduce((v, s) => v + s.amountTiyn, 0n)).toBe(80000n);
  expect(d.statements.reduce((v, s) => v + s.dueTiyn, 0n)).toBe(80000n);
});

it("PRIV-ERASE: репетиция обезличивания сохраняет финансовые строки и откатывает изменения", async () => {
  const { rehearseParentDeletion } =
    await import("@/modules/users/deletion-rehearsal");
  await payment();
  await issue();
  const rel = await db.parentGroupRelationship.findFirstOrThrow({
    where: { groupId },
  });
  const request = await db.accountDeletionRequest.create({
    data: { userId: rel.parentId, status: "PROCESSING" },
  });
  await expect(rehearseParentDeletion(request.id)).rejects.toMatchObject({
    status: 409,
  });
  await applicationCommand(teacher, {
    action: "complete",
    id: applicationId,
    version: 1,
    reason: "COURSE_COMPLETED",
  });
  const before = await db.user.findUniqueOrThrow({
    where: { id: rel.parentId },
  });
  const legacy = await db.outboxMessage.create({
    data: { encryptedPayload: "synthetic-unattributed", expiresAt: new Date() },
  });
  await expect(rehearseParentDeletion(request.id)).rejects.toMatchObject({
    status: 409,
  });
  await db.outboxMessage.delete({ where: { id: legacy.id } });
  expect(await rehearseParentDeletion(request.id)).toEqual({
    profileScrubbed: true,
    retainedLines: 1,
  });
  expect(
    await db.user.findUniqueOrThrow({ where: { id: rel.parentId } }),
  ).toEqual(before);
  expect((await data()).statements[0]!.amountTiyn).toBe(100000n);
});

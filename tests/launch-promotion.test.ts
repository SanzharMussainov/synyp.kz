// Акция запуска (миграция 202611300001_launch_free_tariff, решение владельца от
// 30 ноября 2026 года): связи, созданные до окончания акции, получают LAUNCH_FREE и
// никогда не дают комиссии. Тестовая база по умолчанию работает без акции
// (scripts/security-test-env.mjs); здесь она включается для отдельных случаев.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { db } from "./fixture-db";
import { createCatalogFixture } from "../scripts/catalog-fixture";
import { hashPassword } from "@/modules/auth/password";
import { handleAuth } from "@/modules/auth/http";
import { applicationCommand } from "@/modules/applications/service";
import { financeCommand, financeData } from "@/modules/finance/service";
import { calculation } from "@/modules/finance/statement-calculation";

if (
  process.env.RUN_DB_TESTS !== "1" ||
  new URL(process.env.DATABASE_URL!).pathname !== "/synyp_test" ||
  new URL(process.env.DATABASE_URL!).port !== "5434"
)
  throw new Error("Only isolated test DB");

const origin = "http://127.0.0.1:3000",
  password = "Synthetic-launch-only-2026",
  FUTURE = "2999-01-01T00:00:00Z",
  PAST = "2000-01-01T00:00:00Z";
let hashed = "",
  teacherId = "",
  groupId = "",
  revisionId = "",
  teacher = new Headers();

const promotionEndsAt = (value: string) =>
  db.$executeRaw`UPDATE synyp_admin.commission_promotion SET ends_at = ${value}::timestamptz`;

async function account(role: "PARENT" | "TEACHER", email: string) {
  const u = await db.user.create({
    data: {
      email,
      name: "Synthetic adult",
      phone: "+77000000001",
      emailVerified: true,
      role,
    },
  });
  await db.account.create({
    data: {
      userId: u.id,
      accountId: u.id,
      providerId: "credential",
      password: hashed,
    },
  });
  return u.id;
}
async function login(email: string) {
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
// A parent applies through the application and the teacher approves.
async function enroll() {
  const email = `launch-parent-${randomUUID()}@example.test`;
  await account("PARENT", email);
  const parent = await login(email);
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
  const enrollment = await db.enrollment.findUniqueOrThrow({
    where: { applicationId: a.id },
    include: { relationship: true },
  });
  return enrollment;
}
async function asRuntime<T>(work: (c: Client) => Promise<T>) {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return await work(c);
  } finally {
    await c.end();
  }
}
const sqlCode = (c: Client, text: string, params: unknown[] = []) =>
  c.query(text, params).then(
    () => "ok",
    (e: { code?: string }) => e.code ?? "error",
  );

beforeAll(async () => {
  hashed = await hashPassword(password);
});
beforeEach(async () => {
  await db.$executeRawUnsafe(
    'TRUNCATE "OutboxMessage","User","Category","City","EducationLevel","ExamType","RateLimitBucket","AuditEvent" CASCADE',
  );
  process.env.CATALOG_DEMO_MODE = "false";
  teacherId = (await createCatalogFixture()).teacherId;
  await db.group.updateMany({ data: { isDemo: false } });
  await db.teacherProfile.updateMany({ data: { isDemo: false } });
  await db.account.create({
    data: {
      userId: teacherId,
      accountId: teacherId,
      providerId: "credential",
      password: hashed,
    },
  });
  teacher = await login("catalog-fixture@example.test");
  const g = await db.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-2" },
  });
  groupId = g.id;
  revisionId = g.publishedRevisionId!;
});
afterEach(async () => {
  await promotionEndsAt(PAST);
});
afterAll(async () => {
  await db.$disconnect();
});

it("LAUNCH-01 во время акции новая связь без комиссии: тариф, отметки, расчёт", async () => {
  await promotionEndsAt(FUTURE);
  const en = await enroll();
  expect(en.relationship.tariff).toBe("LAUNCH_FREE");
  // Отметка занятия для такой связи не принимается: комиссии по ней нет.
  await expect(
    financeCommand(teacher, {
      requestId: randomUUID(),
      action: "lesson",
      enrollmentId: en.id,
      localDate: "2026-12-10",
      startTime: "10:00",
      amountKzt: "3000",
      priceBasis: "ENROLLMENT_TERMS",
      status: "PAID",
    }),
  ).rejects.toBeTruthy();
  expect(await db.commissionLesson.count()).toBe(0);
  const d = await financeData(teacher);
  if (d.kind !== "finance") throw Error("expected teacher finance data");
  expect(d.terms.find((t) => t.id === en.relationshipId)?.tariff).toBe(
    "LAUNCH_FREE",
  );
  expect(d.weeklyEstimates.has(en.relationshipId)).toBe(false);
  expect(d.preview).toHaveLength(0);
  // Расчёт ведомости, которым пользуется доверенный путь, строк не даёт.
  const calc = await db.$transaction((tx) => calculation(tx, teacherId));
  expect(calc.lines).toHaveLength(0);
  expect(calc.weeklyEstimates.size).toBe(0);
});

it("LAUNCH-02 после акции — обычный тариф; тариф акции закреплён на связи", async () => {
  const regular = await enroll();
  expect(regular.relationship.tariff).toBe("ONE_WEEK_LESSON_VALUE");
  await promotionEndsAt(FUTURE);
  const free = await enroll();
  expect(free.relationship.tariff).toBe("LAUNCH_FREE");
  // Окончание акции не меняет уже созданную связь.
  await promotionEndsAt(PAST);
  expect(
    (
      await db.parentGroupRelationship.findUniqueOrThrow({
        where: { id: free.relationshipId },
      })
    ).tariff,
  ).toBe("LAUNCH_FREE");
  // Родитель, впервые подавший заявку во время акции, после её окончания подаёт
  // заявку в ту же группу снова: связь та же, тариф акции сохраняется.
  await promotionEndsAt(FUTURE);
  const email = `launch-again-${randomUUID()}@example.test`;
  await account("PARENT", email);
  const again = await login(email);
  const apply = () =>
    applicationCommand(again, {
      action: "apply",
      groupId,
      revisionId,
      requestId: randomUUID(),
      educationLevelId: "",
      contactConsent: true,
    });
  const first = await apply();
  await applicationCommand(teacher, {
    action: "reject",
    id: first.id,
    version: 0,
    reason: "NO_SEATS",
  });
  await promotionEndsAt(PAST);
  const second = await apply();
  const [a, b] = await Promise.all(
    [first.id, second.id].map((id) =>
      db.application.findUniqueOrThrow({
        where: { id },
        include: { relationship: true },
      }),
    ),
  );
  expect(b!.relationshipId).toBe(a!.relationshipId);
  expect(b!.relationship.tariff).toBe("LAUNCH_FREE");
});

it("LAUNCH-03 роль приложения не выбирает, не обходит и не продлевает акцию", async () => {
  const parents = await Promise.all(
    [1, 2, 3].map((i) => account("PARENT", `launch-sql-${i}@example.test`)),
  );
  const insert = `INSERT INTO "ParentGroupRelationship" ("id","parentId","groupId"$4) VALUES ($1,$2,$3$5) RETURNING "tariff"`;
  const relationship = (c: Client, parentId: string, tariff?: string) =>
    c.query(
      insert
        .replace("$4", tariff ? ',"tariff"' : "")
        .replace("$5", tariff ? ',$4::"CommissionTariff"' : ""),
      [randomUUID(), parentId, groupId, ...(tariff ? [tariff] : [])],
    );
  await asRuntime(async (c) => {
    // После акции бесплатный тариф выбрать нельзя.
    expect(
      await sqlCode(
        c,
        insert
          .replace("$4", ',"tariff"')
          .replace("$5", ',$4::"CommissionTariff"'),
        [randomUUID(), parents[0], groupId, "LAUNCH_FREE"],
      ),
    ).toBe("42501");
    // Во время акции её нельзя обойти: тариф назначает база.
    await promotionEndsAt(FUTURE);
    const plain = await relationship(c, parents[1]!);
    expect(plain.rows[0].tariff).toBe("LAUNCH_FREE");
    const explicit = await relationship(
      c,
      parents[2]!,
      "ONE_WEEK_LESSON_VALUE",
    );
    expect(explicit.rows[0].tariff).toBe("LAUNCH_FREE");
    // Тариф связи не меняется, срок акции приложению недоступен.
    expect(
      await sqlCode(
        c,
        `UPDATE "ParentGroupRelationship" SET "tariff"='ONE_WEEK_LESSON_VALUE' WHERE "parentId"=$1`,
        [parents[1]],
      ),
    ).toBe("23514");
    expect(
      await sqlCode(
        c,
        "UPDATE synyp_admin.commission_promotion SET ends_at = '2999-12-31'",
      ),
    ).toBe("42501");
    expect(
      await sqlCode(c, "SELECT * FROM synyp_admin.commission_promotion"),
    ).toBe("42501");
    // Старый тариф новой связи не даётся ни во время акции, ни после.
    const legacy = (parentId: string) =>
      sqlCode(
        c,
        insert
          .replace("$4", ',"tariff"')
          .replace("$5", ',$4::"CommissionTariff"'),
        [randomUUID(), parentId, groupId, "LEGACY_THREE_MONTH_PERCENT"],
      );
    expect(await legacy(parents[0]!)).toBe("42501");
    // Связь акции нельзя переставить на другого родителя или в другую группу.
    const other = await db.group.findUniqueOrThrow({
      where: { slug: "demo-lesson-1" },
    });
    expect(
      await sqlCode(
        c,
        `UPDATE "ParentGroupRelationship" SET "parentId"=$2 WHERE "parentId"=$1`,
        [parents[1], parents[0]],
      ),
    ).toBe("42501");
    expect(
      await sqlCode(
        c,
        `UPDATE "ParentGroupRelationship" SET "groupId"=$2 WHERE "parentId"=$1`,
        [parents[1], other.id],
      ),
    ).toBe("42501");
    await promotionEndsAt(PAST);
    expect(await legacy(parents[0]!)).toBe("42501");
  });
  // Роль доверенного финансового пути срок акции тоже не видит и не меняет.
  const financeAdmin = new Client({
    connectionString: process.env.FINANCE_ADMIN_DATABASE_URL,
  });
  await financeAdmin.connect();
  try {
    for (const text of [
      "SELECT * FROM synyp_admin.commission_promotion",
      "UPDATE synyp_admin.commission_promotion SET ends_at = '2999-12-31'",
    ])
      expect(await sqlCode(financeAdmin, text)).toBe("42501");
  } finally {
    await financeAdmin.end();
  }
});

it("LAUNCH-04 по связи акции база не принимает занятия и оплаты даже в обход приложения", async () => {
  await promotionEndsAt(FUTURE);
  const en = await enroll();
  const lesson = db.$executeRaw`INSERT INTO "CommissionLesson" ("id","relationshipId","enrollmentId","localDate","startMinute","priceTiyn","conducted","priceSource")
    VALUES (${randomUUID()}, ${en.relationshipId}, ${en.id}, '2026-12-10'::date, 600, 300000, true, 'ENROLLMENT_TERMS')`;
  await expect(lesson).rejects.toThrow(/launch-promotion/);
  const event = db.$executeRaw`INSERT INTO "TuitionEvent" ("id","teacherId","relationshipId","enrollmentId","serviceMonth","kind","amountTiyn","reason")
    VALUES (${randomUUID()}, ${teacherId}, ${en.relationshipId}, ${en.id}, '2026-12', 'PAYMENT', 300000, 'PAYMENT_RECEIVED')`;
  await expect(event).rejects.toThrow(/launch-promotion/);
  // Строку ведомости по такой связи не записать ни с её тарифом, ни с обычным.
  for (const tariff of ["LAUNCH_FREE", "ONE_WEEK_LESSON_VALUE"])
    await expect(
      db.$executeRaw`INSERT INTO "FinanceLine" ("id","statementId","relationshipId","serviceMonth","netTiyn","targetTiyn","previousTiyn","amountTiyn","rateBps","monthLimit","tariff")
        VALUES (${randomUUID()}, 'no-statement', ${en.relationshipId}, '2026-12', 0, 0, 0, 300000, 0, 0, ${tariff}::"CommissionTariff")`,
    ).rejects.toThrow(/launch-promotion/);
});

// Stage 1 of the financial security architecture (docs/ADMIN_PRIVILEGE_HARDENING_REPORT.md):
// the shared application role cannot grant administrator powers, forge the second factor
// or read MFA secrets; ordinary authentication keeps working. Writes go only to the
// isolated synyp_test with synthetic accounts and synthetic MFA keys.
import { afterAll, beforeEach, expect, it } from "vitest";
import { createDecipheriv, randomUUID } from "node:crypto";
import pg from "pg";
import { db } from "./fixture-db";
import { operatorEnroll } from "./mfa-helper";
import { handleAuth } from "@/modules/auth/http";
import { requireUser } from "@/modules/auth/service";
import { bootstrapAdmin } from "@/modules/auth/bootstrap";
import { totp } from "@/modules/auth/totp";

if (
  process.env.RUN_DB_TESTS !== "1" ||
  new URL(process.env.DATABASE_URL!).pathname !== "/synyp_test" ||
  new URL(process.env.DATABASE_URL!).port !== "5434"
)
  throw new Error("Only isolated test DB");
const origin = "http://127.0.0.1:3000";
const password = "Synthetic-privilege-test-2026";
const post = (action: string, body: unknown, cookie = "") =>
  handleAuth(
    new Request(`${origin}/api/auth/${action}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
        Cookie: cookie,
      },
      body: JSON.stringify(body),
    }),
    action,
  );
const cookies = (r: Response) =>
  r.headers
    .getSetCookie()
    .map((l) => l.split(";")[0])
    .join("; ");
async function latestToken(address: string) {
  for (const row of await db.outboxMessage.findMany({
    orderBy: { createdAt: "desc" },
  })) {
    const [iv, tag, data] = row.encryptedPayload
      .split(".")
      .map((p) => Buffer.from(p, "base64"));
    if (!iv || !tag || !data) continue;
    const d = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(process.env.MAIL_ENCRYPTION_KEY!, "hex"),
      iv,
    );
    d.setAuthTag(tag);
    const m = JSON.parse(
      Buffer.concat([d.update(data), d.final()]).toString("utf8"),
    );
    if (m.to === address)
      return m.text.match(/#token=([a-f0-9]{64})/)![1] as string;
  }
  throw new Error("Тестовое письмо отсутствует");
}
async function account(address: string, role: "PARENT" | "TEACHER") {
  const r = await post("register", {
    email: address,
    password,
    role,
    consent: true,
    ...(role === "TEACHER" ? { displayName: "Синтетический учитель" } : {}),
  });
  expect(r.status).toBe(200);
  expect(
    (await post("verify-email", { token: await latestToken(address) })).status,
  ).toBe(200);
  return (await db.user.findUniqueOrThrow({ where: { email: address } })).id;
}
async function login(address: string) {
  const r = await post("login", { email: address, password });
  expect(r.status).toBe(200);
  return cookies(r);
}
async function admin(address = "privilege-admin@example.test") {
  await bootstrapAdmin(address, password, db);
  await post("verify-email", { token: await latestToken(address) });
  return (await db.user.findUniqueOrThrow({ where: { email: address } })).id;
}
async function runtime<T>(work: (c: pg.Client) => Promise<T>) {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    expect((await c.query("select current_user")).rows[0].current_user).toBe(
      "synyp_runtime",
    );
    return await work(c);
  } finally {
    await c.end();
  }
}
const code = (c: pg.Client, sql: string, params: unknown[] = []) =>
  c.query(sql, params).then(
    () => "ok",
    (e: { code?: string }) => e.code ?? "error",
  );
const step = () => Math.floor(Date.now() / 30000);

beforeEach(async () => {
  await db.$executeRawUnsafe(
    'TRUNCATE TABLE "User", "Session", "Account", "Verification", "ConsentRecord", "ActionToken", "RateLimitBucket", "AccountDeletionRequest", "TeacherProfile", "AdminMfaCredential", "AuditEvent", "OutboxMessage" CASCADE',
  );
});
afterAll(async () => {
  await db.$disconnect();
});

it("ADMIN-PRIV-01 runtime не повышает ни свою, ни чужую роль и не создаёт ADMIN", async () => {
  const parent = await account("privilege-parent@example.test", "PARENT");
  const teacher = await account("privilege-teacher@example.test", "TEACHER");
  await runtime(async (c) => {
    expect(
      await code(c, `UPDATE "User" SET "role"='ADMIN' WHERE "id"=$1`, [parent]),
    ).toBe("42501");
    expect(
      await code(c, `UPDATE "User" SET "role"='PARENT' WHERE "id"=$1`, [
        teacher,
      ]),
    ).toBe("42501");
    expect(
      await code(
        c,
        `INSERT INTO "User"("id","name","email","role","updatedAt") VALUES ($1,'x',$2,'ADMIN',now())`,
        [randomUUID(), "forged-admin@example.test"],
      ),
    ).toBe("42501");
    // Ordinary inserts with an allowed role still work for the application role.
    await c.query("BEGIN");
    expect(
      await code(
        c,
        `INSERT INTO "User"("id","name","email","role","updatedAt") VALUES ($1,'x',$2,'TEACHER',now())`,
        [randomUUID(), "plain-teacher@example.test"],
      ),
    ).toBe("ok");
    await c.query("ROLLBACK");
  });
  expect(
    (await db.user.findMany({ orderBy: { email: "asc" } })).map((u) => [
      u.email,
      u.role,
    ]),
  ).toEqual([
    ["privilege-parent@example.test", "PARENT"],
    ["privilege-teacher@example.test", "TEACHER"],
  ]);
});

it("ADMIN-PRIV-02 runtime не подделывает подтверждение MFA ни обновлением, ни новой сессией", async () => {
  const id = await admin();
  await operatorEnroll(id);
  const cookie = await login("privilege-admin@example.test");
  const h = new Headers({ Cookie: cookie });
  const session = await db.session.findFirstOrThrow({ where: { userId: id } });
  await runtime(async (c) => {
    for (const [sql, params] of [
      [
        `UPDATE "Session" SET "mfaVerifiedAt"=now() WHERE "id"=$1`,
        [session.id],
      ],
      [`UPDATE "Session" SET "userId"=$2 WHERE "id"=$1`, [session.id, id]],
      [
        `INSERT INTO "Session"("id","token","expiresAt","updatedAt","userId","mfaVerifiedAt") VALUES ($1,$2,now()+interval '1 hour',now(),$3,now())`,
        [randomUUID(), randomUUID(), id],
      ],
    ] as const)
      expect(await code(c, sql, [...params])).toBe("42501");
  });
  await expect(requireUser(h, ["ADMIN"])).rejects.toMatchObject({
    status: 403,
  });
  expect(
    (await db.session.findUniqueOrThrow({ where: { id: session.id } }))
      .mfaVerifiedAt,
  ).toBeNull();
});

it("ADMIN-PRIV-03 runtime не читает секреты MFA и не вызывает операторские функции", async () => {
  const id = await admin();
  await operatorEnroll(id);
  await runtime(async (c) => {
    for (const sql of [
      "SELECT * FROM synyp_admin.mfa_factor",
      'SELECT * FROM "AdminMfaCredential"',
      "SELECT synyp_admin.totp('\\x00'::bytea, 1)",
      "SELECT synyp_admin.enroll_mfa('x', '\\x00'::bytea, ARRAY[]::text[])",
      "SELECT synyp_admin.reset_mfa('x')",
      `SELECT synyp_admin.set_role('x', 'ADMIN')`,
      "SELECT synyp_crypto.hmac('a'::bytea, 'b'::bytea, 'sha1')",
      "CREATE TABLE synyp_admin.x(y int)",
    ])
      expect(await code(c, sql)).toBe("42501");
    expect(
      (await c.query("SELECT synyp_admin.mfa_status($1) AS s", [id])).rows[0].s,
    ).toBe(true);
  });
});

it("ADMIN-PRIV-04 учётные данные и личность ADMIN неизменяемы для runtime; сброс пароля администратору не выдаётся", async () => {
  const id = await admin();
  await runtime(async (c) => {
    for (const [sql, params] of [
      [
        `UPDATE "User" SET "email"='taken-over@example.test' WHERE "id"=$1`,
        [id],
      ],
      [`UPDATE "User" SET "suspended"=true WHERE "id"=$1`, [id]],
      [`UPDATE "User" SET "emailVerified"=false WHERE "id"=$1`, [id]],
      [`UPDATE "Account" SET "password"='forged' WHERE "userId"=$1`, [id]],
      [
        `INSERT INTO "Account"("id","accountId","providerId","userId","password","updatedAt") VALUES ($1,$1,'credential2',$2,'forged',now())`,
        [randomUUID(), id],
      ],
    ] as const)
      expect(await code(c, sql, [...params])).toBe("42501");
    // The administrator's own profile fields remain editable.
    expect(
      await code(c, `UPDATE "User" SET "phone"='+77000000009' WHERE "id"=$1`, [
        id,
      ]),
    ).toBe("ok");
  });
  const before = await db.outboxMessage.count();
  expect(
    (await post("forgot-password", { email: "privilege-admin@example.test" }))
      .status,
  ).toBe(200);
  expect(await db.outboxMessage.count()).toBe(before);
  expect(
    await db.actionToken.count({
      where: { userId: id, purpose: "RESET_PASSWORD" },
    }),
  ).toBe(0);
});

it("ADMIN-PRIV-05 обычная регистрация, вход, профиль, сброс пароля и выход работают", async () => {
  const address = "privilege-plain@example.test";
  await account(address, "PARENT");
  const cookie = await login(address);
  expect(
    (
      await post(
        "profile",
        { phone: "+7 700 000 00 01", city: "Город" },
        cookie,
      )
    ).status,
  ).toBe(200);
  expect((await requireUser(new Headers({ Cookie: cookie }))).role).toBe(
    "PARENT",
  );
  expect((await post("forgot-password", { email: address })).status).toBe(200);
  const token = await latestToken(address);
  expect(
    (
      await post("reset-password", {
        token,
        password: "Synthetic-privilege-new-2026",
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await post("login", {
        email: address,
        password: "Synthetic-privilege-new-2026",
      })
    ).status,
  ).toBe(200);
  expect((await post("logout", {}, cookie)).status).toBeLessThan(500);
});

it("ADMIN-PRIV-06 MFA настраивает оператор; код, повтор, блокировка, резервный код и сброс", async () => {
  const id = await admin();
  const cookie = await login("privilege-admin@example.test");
  const h = new Headers({ Cookie: cookie });
  expect(await (await post("mfa", { action: "start" }, cookie)).json()).toEqual(
    { configured: false },
  );
  expect(
    (await post("mfa", { action: "verify", code: "123456" }, cookie)).status,
  ).toBe(403);
  const { secret, codes } = await operatorEnroll(id);
  expect(await (await post("mfa", { action: "start" }, cookie)).json()).toEqual(
    { configured: true },
  );
  const now = totp(secret, step());
  expect(
    (await post("mfa", { action: "verify", code: now }, cookie)).status,
  ).toBe(200);
  expect((await requireUser(h, ["ADMIN"])).role).toBe("ADMIN");
  // The same step is spent: a second session cannot reuse it.
  const second = await login("privilege-admin@example.test");
  expect(
    (await post("mfa", { action: "verify", code: now }, second)).status,
  ).toBe(403);
  // The replay counted as a failure; four more lock the factor for 15 minutes, even
  // for a correct recovery code. The application's own rate limit is cleared first so
  // that the refusal below comes from the database lockout.
  for (let n = 0; n < 4; n++)
    expect(
      (await post("mfa", { action: "verify", code: "000000" }, second)).status,
    ).toBe(403);
  await db.rateLimitBucket.deleteMany();
  expect(
    (await post("mfa", { action: "verify", code: codes[0] }, second)).status,
  ).toBe(429);
  expect(
    await db.auditEvent.count({ where: { action: "ADMIN_MFA_FAILED" } }),
  ).toBe(5);
  // The operator resets and re-enrols; recovery codes work once.
  await db.rateLimitBucket.deleteMany();
  await db.$executeRaw`SELECT synyp_admin.reset_mfa(${id})`;
  await expect(requireUser(h, ["ADMIN"])).rejects.toMatchObject({
    status: 403,
  });
  const fresh = await operatorEnroll(id);
  expect(
    (await post("mfa", { action: "verify", code: fresh.codes[3] }, second))
      .status,
  ).toBe(200);
  const third = await login("privilege-admin@example.test");
  expect(
    (await post("mfa", { action: "verify", code: fresh.codes[3] }, third))
      .status,
  ).toBe(403);
});

it("ADMIN-PRIV-07 TOTP в PostgreSQL совпадает с RFC 6238 и с приложением", async () => {
  const rfc = Buffer.from("12345678901234567890");
  for (const [time, expected] of [
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
    [20000000000, "353130"],
  ] as const) {
    const [row] = await db.$queryRaw<{ c: string }[]>`
      SELECT synyp_admin.totp(${rfc}, ${BigInt(Math.floor(time / 30))}) AS c`;
    expect(row!.c).toBe(expected);
  }
  const { newFactor } = await import("@/modules/auth/mfa-operator");
  const f = newFactor("cross-check");
  for (const s of [0, 1, step(), step() + 1, 2 ** 40]) {
    const [row] = await db.$queryRaw<{ c: string }[]>`
      SELECT synyp_admin.totp(${f.secretBytes}, ${BigInt(s)}) AS c`;
    expect(row!.c).toBe(totp(f.secret, s));
  }
});

it("ADMIN-PRIV-08 административные операции требуют проверенной сессии; verify_mfa отклоняет чужие и истёкшие сессии", async () => {
  const id = await admin();
  const { secret } = await operatorEnroll(id);
  const parent = await account("privilege-other@example.test", "PARENT");
  const cookie = await login("privilege-admin@example.test");
  const h = new Headers({ Cookie: cookie });
  const { adminCommand } = await import("@/modules/admin/service");
  const { financeData } = await import("@/modules/finance/service");
  await expect(
    adminCommand(h, { action: "seed-taxonomies", confirm: true }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(financeData(h)).rejects.toMatchObject({ status: 403 });
  const parentCookie = await login("privilege-other@example.test");
  const parentSession = await db.session.findFirstOrThrow({
    where: { userId: parent },
  });
  const adminSession = await db.session.findFirstOrThrow({
    where: { userId: id },
  });
  await runtime(async (c) => {
    const verify = (sid: string) =>
      c
        .query("SELECT synyp_admin.verify_mfa($1, $2) AS r", [
          sid,
          totp(secret, step()),
        ])
        .then((r) => r.rows[0].r as string);
    expect(await verify(parentSession.id)).toBe("DENIED");
    expect(await verify(randomUUID())).toBe("DENIED");
  });
  await db.session.update({
    where: { id: adminSession.id },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  await runtime(async (c) => {
    expect(
      (
        await c.query("SELECT synyp_admin.verify_mfa($1, $2) AS r", [
          adminSession.id,
          totp(secret, step()),
        ])
      ).rows[0].r,
    ).toBe("DENIED");
  });
  expect(parentCookie).toBeTruthy();
  const fresh = await login("privilege-admin@example.test");
  expect(
    (await post("mfa", { action: "verify", code: totp(secret, step()) }, fresh))
      .status,
  ).toBe(200);
  expect(
    await adminCommand(new Headers({ Cookie: fresh }), {
      action: "seed-taxonomies",
      confirm: true,
    }),
  ).toBeTruthy();
});

it("ADMIN-PRIV-09 оператор: назначение роли закрывает сессии, MFA только для ADMIN, функции отказывают не-владельцу", async () => {
  const teacher = await account("privilege-promoted@example.test", "TEACHER");
  await expect(operatorEnroll(teacher)).rejects.toThrow();
  await login("privilege-promoted@example.test");
  await db.$executeRaw`SELECT synyp_admin.set_role(${teacher}, 'ADMIN'::"Role")`;
  expect(await db.session.count({ where: { userId: teacher } })).toBe(0);
  expect(
    (await db.user.findUniqueOrThrow({ where: { id: teacher } })).role,
  ).toBe("ADMIN");
  await operatorEnroll(teacher);
  await db.$executeRaw`SELECT synyp_admin.set_role(${teacher}, 'TEACHER'::"Role")`;
  const [row] = await db.$queryRaw<{ s: boolean }[]>`
    SELECT synyp_admin.mfa_status(${teacher}) AS s`;
  expect(row!.s).toBe(false);
  expect(
    await db.auditEvent.count({
      where: { action: { startsWith: "ROLE_SET_BY_OPERATOR" } },
    }),
  ).toBe(2);
});

it("ADMIN-PRIV-10 триггеры защищают роли, учётные данные ADMIN и MFA даже при табличных правах на запись", async () => {
  const id = await admin();
  const parent = await account("privilege-guard@example.test", "PARENT");
  await login("privilege-admin@example.test");
  const session = await db.session.findFirstOrThrow({ where: { userId: id } });
  const role = "synyp_probe_" + randomUUID().replaceAll("-", "").slice(0, 12);
  const owner = new pg.Client({
    connectionString: process.env.FIXTURE_DATABASE_URL,
  });
  await owner.connect();
  try {
    await owner.query(`CREATE ROLE ${role} NOLOGIN`);
    await owner.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await owner.query(
      `GRANT SELECT, INSERT, UPDATE ON "User","Account","Session" TO ${role}`,
    );
    for (const [sql, params] of [
      [`UPDATE "User" SET "role"='ADMIN' WHERE "id"=$1`, [parent]],
      [`UPDATE "User" SET "email"='x@example.test' WHERE "id"=$1`, [id]],
      [`UPDATE "Account" SET "password"='forged' WHERE "userId"=$1`, [id]],
      [
        `UPDATE "Session" SET "mfaVerifiedAt"=now() WHERE "id"=$1`,
        [session.id],
      ],
    ] as const) {
      await owner.query("BEGIN");
      await owner.query(`SET LOCAL ROLE ${role}`);
      expect(await code(owner, sql, [...params])).toBe("42501");
      await owner.query("ROLLBACK");
    }
  } finally {
    await owner.query("ROLLBACK").catch(() => undefined);
    await owner.query(`DROP OWNED BY ${role}`).catch(() => undefined);
    await owner.query(`DROP ROLE IF EXISTS ${role}`);
    await owner.end();
  }
});

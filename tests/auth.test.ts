import { enrollTestAdmin } from "./mfa-helper";
import { POLICY_VERSION } from "../src/modules/auth/policy";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createDecipheriv, createHash, createHmac } from "node:crypto";
import { db } from "./fixture-db";
import { handleAuth } from "@/modules/auth/http";
import { requireUser } from "@/modules/auth/service";
import { verifyPassword } from "@/modules/auth/password";
import {
  LOGIN_ACCOUNT_CEILING,
  LOGIN_ATTEMPTS,
  limit,
} from "@/modules/auth/rate-limit";
import { bootstrapAdmin } from "@/modules/auth/bootstrap";
import {
  deliveryFailure,
  sendPendingMail,
} from "@/modules/notifications/outbox";
import { totp } from "@/modules/auth/totp";

if (
  process.env.RUN_DB_TESTS !== "1" ||
  !process.env.DATABASE_URL?.endsWith("/synyp_test")
)
  throw new Error("Запускайте только npm test с отдельной локальной БД.");
const origin = "http://127.0.0.1:3000";
const password = "Synthetic-test-password-2026";
const email = "parent@example.test";
function post(
  action: string,
  body: unknown,
  cookie = "",
  requestOrigin = origin,
) {
  return handleAuth(
    new Request(`${origin}/api/auth/${action}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: requestOrigin,
        Cookie: cookie,
      },
      body: JSON.stringify(body),
    }),
    action,
  );
}
function cookies(response: Response) {
  return response.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
}
async function latestToken(address = email) {
  const messages = await db.outboxMessage.findMany({
    orderBy: { createdAt: "desc" },
  });
  for (const row of messages) {
    const [iv, tag, data] = row.encryptedPayload
      .split(".")
      .map((part) => Buffer.from(part, "base64"));
    if (!iv || !tag || !data) continue;
    const decipher = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(process.env.MAIL_ENCRYPTION_KEY!, "hex"),
      iv,
    );
    decipher.setAuthTag(tag);
    const message = JSON.parse(
      Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8"),
    );
    if (message.to === address)
      return message.text.match(/#token=([a-f0-9]{64})/)![1] as string;
  }
  throw new Error("Тестовое письмо отсутствует");
}
async function signup(address = email, role: "PARENT" | "TEACHER" = "PARENT") {
  expect(
    (
      await post("register", {
        email: address,
        password,
        role,
        consent: true,
        ...(role === "TEACHER"
          ? { displayName: "Тестовый преподаватель" }
          : {}),
      })
    ).status,
  ).toBe(200);
}
async function verified(
  address = email,
  role: "PARENT" | "TEACHER" = "PARENT",
) {
  await signup(address, role);
  expect(
    (await post("verify-email", { token: await latestToken(address) })).status,
  ).toBe(200);
}
async function login(address = email, pass = password) {
  const response = await post("login", { email: address, password: pass });
  expect(response.status).toBe(200);
  return cookies(response);
}
beforeEach(async () => {
  // Только изолированная synyp_test; никаких данных разработки.
  await db.$executeRawUnsafe(
    'TRUNCATE TABLE "User", "Session", "Account", "Verification", "ConsentRecord", "ActionToken", "RateLimitBucket", "AccountDeletionRequest", "TeacherProfile", "AdminMfaCredential", "Group", "ParentGroupRelationship", "AuditEvent", "OutboxMessage", "RetentionPolicy" CASCADE',
  );
});
afterAll(async () => {
  await db.$disconnect();
});

describe("Регистрация и согласия", () => {
  it("создаёт родителя с Argon2id и двумя версиями согласия без детских данных", async () => {
    await signup();
    const user = await db.user.findUniqueOrThrow({
      where: { email },
      include: { accounts: true, consents: true },
    });
    expect(user.role).toBe("PARENT");
    expect(user.emailVerified).toBe(false);
    expect(user.accounts[0]!.password).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(user.accounts[0]!.password!, password)).toBe(
      true,
    );
    expect(user.consents).toHaveLength(2);
    expect(
      user.consents.every((record) => record.policyVersion === POLICY_VERSION),
    ).toBe(true);
    const token = await latestToken();
    expect((await db.actionToken.findFirstOrThrow()).tokenHash).toBe(
      createHash("sha256").update(token).digest("hex"),
    );
    expect(
      (await db.outboxMessage.findFirstOrThrow()).encryptedPayload,
    ).not.toContain(token);
  });
  it("создаёт преподавателя и обязательное публичное имя", async () => {
    await signup("teacher@example.test", "TEACHER");
    expect(await db.teacherProfile.count()).toBe(1);
    expect(
      (
        await post("register", {
          email,
          password,
          role: "TEACHER",
          consent: true,
        })
      ).status,
    ).toBe(400);
  });
  it("блокирует ADMIN, отсутствие согласия, короткий пароль и лишние поля", async () => {
    const base = { email, password, role: "PARENT", consent: true };
    for (const body of [
      { ...base, role: "ADMIN" },
      { ...base, consent: false },
      { ...base, password: "short" },
      { ...base, childName: "Не собирать" },
    ])
      expect((await post("register", body)).status).toBe(400);
    expect(await db.user.count()).toBe(0);
  });
  it("одинаково отвечает на существующий и новый email; параллельная регистрация не дублирует аккаунт", async () => {
    const body = {
      email: " PARENT@example.test ",
      password,
      role: "PARENT",
      consent: true,
    };
    const results = await Promise.all([
      post("register", body),
      post("register", body),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(await results[0]!.json()).toEqual(await results[1]!.json());
    expect(await db.user.count()).toBe(1);
    expect(await db.consentRecord.count()).toBe(2);
  });
});
describe("Токены, вход и сессии", () => {
  it("не впускает до подтверждения, токен одноразовый", async () => {
    await signup();
    expect((await post("login", { email, password })).status).toBe(401);
    const token = await latestToken();
    expect((await post("verify-email", { token })).status).toBe(200);
    expect((await post("verify-email", { token })).status).toBe(400);
    const response = await post("login", { email, password });
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie().join()).toMatch(/httponly/i);
    expect(response.headers.getSetCookie().join()).toMatch(/samesite=lax/i);
    expect(JSON.stringify(await response.json())).not.toMatch(
      /session_token|token|password/,
    );
  });
  it("не принимает истёкший и поддельный токен", async () => {
    await signup();
    const token = await latestToken();
    await db.actionToken.updateMany({ data: { expiresAt: new Date(0) } });
    expect((await post("verify-email", { token })).status).toBe(400);
    expect((await post("verify-email", { token: "0".repeat(64) })).status).toBe(
      400,
    );
  });
  it("только один из двух конкурентных запросов погашает токен", async () => {
    await signup();
    const token = await latestToken();
    const responses = await Promise.all([
      post("verify-email", { token }),
      post("verify-email", { token }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 400]);
  });
  it("повторное письмо инвалидирует предыдущую ссылку", async () => {
    await signup();
    const first = await latestToken();
    await post("resend-verification", { email });
    expect((await post("verify-email", { token: first })).status).toBe(400);
    expect(
      (await post("verify-email", { token: await latestToken() })).status,
    ).toBe(200);
  });
  it("не перечисляет аккаунты через неверный вход и восстановление", async () => {
    await verified();
    const known = await post("login", {
      email,
      password: "Wrong-test-password",
    });
    const unknown = await post("login", {
      email: "absent@example.test",
      password,
    });
    expect(known.status).toBe(401);
    expect(await known.json()).toEqual(await unknown.json());
    expect(await (await post("forgot-password", { email })).json()).toEqual(
      await (
        await post("forgot-password", { email: "absent@example.test" })
      ).json(),
    );
  });
  it("восстановление меняет пароль и отзывает все сессии, токен нельзя повторить", async () => {
    await verified();
    const cookie = await login();
    await login();
    await post("forgot-password", { email });
    const token = await latestToken();
    expect(
      (await post("reset-password", { token, password: "short" })).status,
    ).toBe(400);
    const newPassword = "New-synthetic-password-2026";
    expect(
      (await post("reset-password", { token, password: newPassword })).status,
    ).toBe(200);
    expect(await db.session.count()).toBe(0);
    await expect(
      requireUser(new Headers({ Cookie: cookie })),
    ).rejects.toMatchObject({ status: 401 });
    expect(
      (await post("reset-password", { token, password: newPassword })).status,
    ).toBe(400);
    expect((await post("login", { email, password })).status).toBe(401);
    await login(email, newPassword);
  });
  it("выход и истечение сессии закрывают доступ", async () => {
    await verified();
    const cookie = await login();
    expect((await post("logout", {}, cookie)).status).toBe(200);
    await expect(
      requireUser(new Headers({ Cookie: cookie })),
    ).rejects.toMatchObject({ status: 401 });
    const second = await login();
    await db.session.updateMany({ data: { expiresAt: new Date(0) } });
    await expect(
      requireUser(new Headers({ Cookie: second })),
    ).rejects.toMatchObject({ status: 401 });
  });
});
describe("Серверные права и профиль", () => {
  it("проверяет родителя, преподавателя и ADMIN; роль нельзя подменить", async () => {
    await verified();
    await verified("teacher@example.test", "TEACHER");
    const parent = new Headers({ Cookie: await login() });
    const teacher = new Headers({
      Cookie: await login("teacher@example.test"),
    });
    expect((await requireUser(parent, ["PARENT"])).role).toBe("PARENT");
    expect((await requireUser(teacher, ["TEACHER"])).role).toBe("TEACHER");
    await expect(
      requireUser(parent, ["TEACHER", "ADMIN"]),
    ).rejects.toMatchObject({ status: 403 });
    await expect(requireUser(teacher, ["ADMIN"])).rejects.toMatchObject({
      status: 403,
    });
    expect(
      (
        await post(
          "profile",
          { phone: "", city: "", role: "ADMIN" },
          parent.get("cookie")!,
        )
      ).status,
    ).toBe(400);
    await bootstrapAdmin("admin@example.test", password, db);
    expect(
      (
        await post("verify-email", {
          token: await latestToken("admin@example.test"),
        })
      ).status,
    ).toBe(200);
    const adminHeaders = new Headers({
      Cookie: await login("admin@example.test"),
    });
    await expect(requireUser(adminHeaders, ["ADMIN"])).rejects.toMatchObject({
      status: 403,
    });
    await enrollTestAdmin(adminHeaders);
    expect((await requireUser(adminHeaders, ["ADMIN"])).role).toBe("ADMIN");
    await expect(
      bootstrapAdmin("other@example.test", password, db),
    ).rejects.toMatchObject({ status: 409 });
  });
  it("изменяет только разрешённые данные своего профиля и записывает запрос удаления", async () => {
    await verified();
    const cookie = await login();
    expect(
      (
        await post(
          "profile",
          { phone: "+7 700 000 00 00", city: "Тестовый город" },
          cookie,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await post(
          "profile",
          { phone: "", city: "", userId: "someone-else" },
          cookie,
        )
      ).status,
    ).toBe(400);
    expect((await post("profile", { phone: "", city: "" })).status).toBe(401);
    expect(
      (await post("delete-request", { confirm: true }, cookie)).status,
    ).toBe(200);
    expect(
      (await post("delete-request", { confirm: true }, cookie)).status,
    ).toBe(200);
    expect(await db.accountDeletionRequest.count()).toBe(1);
    expect(await db.user.count()).toBe(1);
  });
  it("публичное имя преподавателя не меняется через профиль аккаунта", async () => {
    await verified(email, "TEACHER");
    const cookie = await login();
    const response = await post(
      "profile",
      { phone: "", city: "", displayName: "Другое имя" },
      cookie,
    );
    expect(response.status).toBe(400);
    expect((await response.json()).message).toContain("публичном профиле");
    const user = await db.user.findUniqueOrThrow({
      where: { email },
      include: { teacherProfile: true },
    });
    expect(user.name).toBe("Тестовый преподаватель");
    expect(user.teacherProfile?.displayName).toBe("Тестовый преподаватель");
  });
  it("блокировка немедленно закрывает существующую сессию", async () => {
    await verified();
    const cookie = await login();
    await db.user.update({ where: { email }, data: { suspended: true } });
    await expect(
      requireUser(new Headers({ Cookie: cookie })),
    ).rejects.toMatchObject({ status: 401 });
    expect((await post("login", { email, password })).status).toBe(401);
  });
});
describe("Защита HTTP и почта", () => {
  it("отклоняет другой Origin, неизвестные действия и небезопасный тип запроса", async () => {
    expect(
      (await post("register", {}, "", "https://attacker.example")).status,
    ).toBe(403);
    expect((await post("sign-up/email", {})).status).toBe(404);
    expect(
      (
        await handleAuth(
          new Request(`${origin}/api/auth/register`, {
            method: "POST",
            headers: { Origin: origin },
            body: "{}",
          }),
          "register",
        )
      ).status,
    ).toBe(415);
    expect((await post("register", { text: "a".repeat(9000) })).status).toBe(
      413,
    );
  });
  it("ограничивает попытки входа по нормализованному email", async () => {
    for (let i = 0; i < 5; i++)
      expect((await post("login", { email, password })).status).toBe(401);
    const response = await post("login", {
      email: email.toUpperCase(),
      password,
    });
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("900");
  });
  it("LOGIN-LIMIT-01 успешный вход не тратит попытки, считаются только неудачные", async () => {
    await verified();
    const wrong = () => post("login", { email, password: password + "x" });
    for (let i = 0; i < LOGIN_ATTEMPTS - 1; i++)
      expect((await wrong()).status).toBe(401);
    await login();
    // До решения владельца успешный вход тоже считался, и эта попытка была бы 429.
    expect((await wrong()).status).toBe(401);
    expect((await wrong()).status).toBe(429);
    // Исчерпанный лимит закрывает и верный пароль: подбор не продолжить.
    expect((await post("login", { email, password })).status).toBe(429);
  });
  it("LOGIN-LIMIT-03 заблокированный с верным паролем попытку не возвращает", async () => {
    await verified();
    await db.user.update({ where: { email }, data: { suspended: true } });
    for (let i = 0; i < LOGIN_ATTEMPTS; i++)
      expect((await post("login", { email, password })).status).toBe(401);
    expect((await post("login", { email, password })).status).toBe(429);
  });
  it("LOGIN-LIMIT-02 посторонний с одного адреса не закрывает вход владельцу аккаунта", async () => {
    await verified();
    const from = (ip: string, pass: string) =>
      handleAuth(
        new Request(`${origin}/api/auth/login`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: origin,
            "X-Synyp-Client-Ip": ip,
          },
          body: JSON.stringify({ email, password: pass }),
        }),
        "login",
      );
    process.env.SYNYP_CLIENT_IP_HEADER = "x-synyp-client-ip";
    try {
      for (let i = 0; i < LOGIN_ATTEMPTS; i++)
        expect((await from("203.0.113.66", "wrong-password-0")).status).toBe(
          401,
        );
      expect((await from("203.0.113.66", "wrong-password-0")).status).toBe(429);
      // Владелец со своего адреса входит.
      expect((await from("198.51.100.10", password)).status).toBe(200);
      // Попытки сверх бюджета пары не расходуют потолок аккаунта.
      const ceilingKey = createHmac("sha256", process.env.AUTH_SECRET!)
        .update(`login-ceiling:${email}`)
        .digest("hex");
      const ceiling = await db.rateLimitBucket.findUniqueOrThrow({
        where: { key: ceilingKey },
      });
      expect(ceiling.count).toBe(LOGIN_ATTEMPTS);
      // Подбор с многих адресов упирается в потолок аккаунта.
      await db.rateLimitBucket.update({
        where: { key: ceilingKey },
        data: { count: LOGIN_ACCOUNT_CEILING },
      });
      const blocked = await from("192.0.2.200", "wrong-password-0");
      expect(blocked.status).toBe(429);
      expect(blocked.headers.get("retry-after")).toBe("900");
      expect((await from("192.0.2.201", password)).status).toBe(429);
      // Отказ потолка не тратит бюджет пары: пока потолок исчерпан чужими попытками,
      // владелец пробует войти, а когда потолок освободится — входит сразу.
      for (let i = 0; i < LOGIN_ATTEMPTS + 1; i++)
        expect((await from("198.51.100.10", password)).status).toBe(429);
      await db.rateLimitBucket.update({
        where: { key: ceilingKey },
        data: { count: 0 },
      });
      expect((await from("198.51.100.10", password)).status).toBe(200);
      // Ключи не содержат email и адрес.
      for (const row of await db.rateLimitBucket.findMany())
        expect(row.key).not.toMatch(/example|203\.0/);
    } finally {
      delete process.env.SYNYP_CLIENT_IP_HEADER;
    }
  });
  it("атомарно ограничивает параллельные запросы, не хранит email в ключах", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => limit("concurrent", email, 3)),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect((await db.rateLimitBucket.findFirstOrThrow()).key).not.toContain(
      email,
    );
  });
  it("SEC-RL один клиент не исчерпывает лимит входа для всех (адрес от прокси)", async () => {
    // Аудит безопасности 4 декабря 2026 года: общий бюджет 300 запросов на весь сайт
    // позволял одному скрипту закрыть вход, регистрацию и восстановление всем.
    const fill = (scope: string, value: string, count: number) =>
      db.rateLimitBucket.create({
        data: {
          key: createHmac("sha256", process.env.AUTH_SECRET!)
            .update(`${scope}:${value}`)
            .digest("hex"),
          count,
          expiresAt: new Date(Date.now() + 900_000),
        },
      });
    const from = (ip: string) =>
      handleAuth(
        new Request(`${origin}/api/auth/login`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: origin,
            "X-Synyp-Client-Ip": ip,
            "X-Forwarded-For": "198.51.100.77",
          },
          body: JSON.stringify({ email, password }),
        }),
        "login",
      );
    process.env.SYNYP_CLIENT_IP_HEADER = "x-synyp-client-ip";
    try {
      await fill("global-auth-client", "203.0.113.1", 300);
      expect((await from("203.0.113.1")).status).toBe(429);
      expect((await from("203.0.113.2")).status).toBe(401);
      // Запросы сверх бюджета адреса не расходуют общий потолок сайта.
      for (let i = 0; i < 5; i++)
        expect((await from("203.0.113.1")).status).toBe(429);
      const ceiling = await db.rateLimitBucket.findUniqueOrThrow({
        where: {
          key: createHmac("sha256", process.env.AUTH_SECRET!)
            .update("global-auth-ceiling:all")
            .digest("hex"),
        },
      });
      expect(ceiling.count).toBe(1);
      // Потолок сайта остаётся: распределённый поток всё равно ограничен.
      await db.rateLimitBucket.update({
        where: { key: ceiling.key },
        data: { count: 3000 },
      });
      expect((await from("203.0.113.3")).status).toBe(429);
    } finally {
      delete process.env.SYNYP_CLIENT_IP_HEADER;
    }
    // Без прокси (локальный запуск) — прежний общий бюджет; заголовок клиента не влияет.
    await db.rateLimitBucket.deleteMany();
    await fill("global-auth", "all", 300);
    expect((await from("203.0.113.9")).status).toBe(429);
  });
  it("доставляет письмо только в локальный Mailpit, очищает зашифрованное содержимое", async () => {
    await signup();
    expect(await sendPendingMail()).toBe(1);
    const message = await db.outboxMessage.findFirstOrThrow();
    expect(message.sentAt).not.toBeNull();
    expect(message.encryptedPayload).toBe("");
    const old = process.env.SMTP_HOST;
    process.env.SMTP_HOST = "smtp.external.example";
    try {
      await expect(sendPendingMail()).rejects.toThrow(
        "Реальный SMTP не разрешён",
      );
    } finally {
      process.env.SMTP_HOST = old || "127.0.0.1";
    }
  });
  it("сбой доставки называет код и этап, без адресов, и оставляет письмо в очереди", async () => {
    expect(deliveryFailure({ code: "ETIMEDOUT", command: "CONN" })).toBe(
      " (ETIMEDOUT CONN)",
    );
    expect(
      deliveryFailure({
        code: "ESOCKET",
        originalCode: "ECONNRESET",
        command: "CONN",
      }),
    ).toBe(" (ESOCKET ECONNRESET CONN)");
    expect(
      deliveryFailure({
        code: "EENVELOPE",
        command: "RCPT TO",
        responseCode: 550,
      }),
    ).toBe(" (EENVELOPE RCPT TO 550)");
    expect(
      deliveryFailure({
        code: "EMESSAGE",
        command: "RCPT TO:<x@example.test>",
      }),
    ).toBe(" (EMESSAGE)");
    expect(deliveryFailure(new Error("x@example.test"))).toBe("");
    expect(deliveryFailure(null)).toBe("");
    await signup();
    const old = process.env.SMTP_PORT;
    process.env.SMTP_PORT = "1"; // nothing listens there: the connection is refused
    try {
      await expect(sendPendingMail()).rejects.toThrow(
        /^Не удалось доставить локальную почту \([A-Z]+( [A-Z]+)? CONN\)\. Проверьте Mailpit; очередь сохранена\.$/,
      );
    } finally {
      if (old === undefined) delete process.env.SMTP_PORT;
      else process.env.SMTP_PORT = old;
    }
    const queued = await db.outboxMessage.findFirstOrThrow();
    expect(queued.sentAt).toBeNull();
    expect(queued.encryptedPayload).not.toBe("");
  });
  it("новая связь родитель/группа уникальна и хранит независимый снимок комиссии", async () => {
    await verified();
    await signup("teacher@example.test", "TEACHER");
    const parent = await db.user.findUniqueOrThrow({ where: { email } });
    const teacher = await db.user.findUniqueOrThrow({
      where: { email: "teacher@example.test" },
    });
    const group = await db.group.create({ data: { teacherId: teacher.id } });
    await db.parentGroupRelationship.create({
      data: {
        parentId: parent.id,
        groupId: group.id,
        commissionRateBps: 1000,
        qualifyingMonthLimit: 3,
      },
    });
    await expect(
      db.parentGroupRelationship.create({
        data: { parentId: parent.id, groupId: group.id },
      }),
    ).rejects.toThrow();
    expect(await db.parentGroupRelationship.count()).toBe(1);
  });
});

it("MFA-SESSION: новый вход требует второго фактора, повтор TOTP и резервного кода запрещён", async () => {
  const address = "synthetic-mfa@example.test";
  await bootstrapAdmin(address, password, db);
  await post("verify-email", { token: await latestToken(address) });
  const first = await login(address),
    h = new Headers({ Cookie: first });
  const { secret, code, codes } = await enrollTestAdmin(h);
  // The database keeps the raw key (unreadable to the runtime role, ADMIN-PRIV tests)
  // and only hashes of the recovery codes.
  const [stored] = await db.$queryRaw<
    { secret: Buffer; recovery_hashes: string[] }[]
  >`SELECT secret, recovery_hashes FROM synyp_admin.mfa_factor`;
  expect(stored!.secret.length).toBe(20);
  expect(stored!.recovery_hashes).not.toContain(codes[0]);
  expect(stored!.recovery_hashes).toHaveLength(10);
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  const next = await login(address),
    fresh = new Headers({ Cookie: next });
  await expect(requireUser(fresh, ["ADMIN"])).rejects.toMatchObject({
    status: 403,
  });
  expect((await post("mfa", { action: "verify", code }, next)).status).toBe(
    403,
  );
  expect(
    (
      await post(
        "mfa",
        { action: "verify", code: codes[0] },
        next,
        "http://invalid.test",
      )
    ).status,
  ).toBe(403);
  const parallel = await Promise.all(
    [1, 2].map(() => post("mfa", { action: "verify", code: codes[0] }, next)),
  );
  expect(parallel.map((r) => r.status).sort()).toEqual([200, 403]);
  expect((await requireUser(fresh, ["ADMIN"])).role).toBe("ADMIN");
  expect(await (await post("mfa", { action: "start" }, next)).json()).toEqual({
    configured: true,
  });
  for (let n = 0; n < 10; n++)
    await post("mfa", { action: "verify", code: "invalid" }, next);
  expect(
    (await post("mfa", { action: "verify", code: codes[1] }, next)).status,
  ).toBe(429);
});

it("MFA-RFC: совместимость с 30-секундным TOTP SHA-1 аутентификатора", async () => {
  const key = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  expect(totp(key, 1)).toBe("287082");
  expect(totp(key, Math.floor(1111111109 / 30))).toBe("081804");
});
describe("Регистрация с Unicode", () => {
  it.each(["Александр", "Айгерім", "Әлихан", "Нұрсұлтан"])(
    "принимает имя %s и Unicode-пароль",
    async (name) => {
      const address = "unicode@example.test";
      const unicodePassword = "ҚазақшаПароль-2026-安全";
      const created = await post("register", {
        email: address,
        password: unicodePassword,
        role: "TEACHER",
        displayName: name,
        consent: true,
      });
      expect(created.status).toBe(200);
      const user = await db.user.findUniqueOrThrow({
        where: { email: address },
        include: { accounts: true },
      });
      expect(user.name).toBe(name);
      expect(
        await verifyPassword(user.accounts[0]!.password!, unicodePassword),
      ).toBe(true);
      await post("verify-email", { token: await latestToken(address) });
      const login = await post("login", {
        email: address,
        password: unicodePassword,
      });
      expect(login.status).toBe(200);
    },
  );
});
describe("HTTP входа: сессия, ошибки запроса и заблокированный вход", () => {
  const get = (action: string, cookie = "") =>
    handleAuth(
      new Request(`${origin}/api/auth/${action}`, {
        headers: { Cookie: cookie },
      }),
      action,
    );
  it("AUTH-HTTP-01 GET session отдаёт только своего пользователя; прочие GET — 404", async () => {
    expect(await (await get("session")).json()).toEqual({ user: null });
    await verified();
    const cookie = await login();
    const own = (await (await get("session", cookie)).json()) as {
      user: { email: string; role: string };
    };
    expect(own.user).toMatchObject({ email, role: "PARENT" });
    expect(JSON.stringify(own)).not.toMatch(/password|token/i);
    expect((await get("login", cookie)).status).toBe(404);
    expect(
      (
        await handleAuth(
          new Request(`${origin}/api/auth/login`, { method: "DELETE" }),
          "login",
        )
      ).status,
    ).toBe(405);
  });
  it("AUTH-HTTP-02 неверный JSON, длинное тело, неизвестное действие и удаление без подтверждения", async () => {
    await verified();
    const cookie = await login();
    const raw = (body: string, headers: Record<string, string> = {}) =>
      handleAuth(
        new Request(`${origin}/api/auth/profile`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: origin,
            Cookie: cookie,
            ...headers,
          },
          body,
        }),
        "profile",
      );
    expect((await raw("{oops")).status).toBe(400);
    expect((await raw("{}", { "Content-Length": "9000" })).status).toBe(413);
    expect((await post("no-such-action", {}, cookie)).status).toBe(404);
    const unconfirmed = await post("delete-request", {}, cookie);
    expect(unconfirmed.status).toBe(400);
    expect(await db.accountDeletionRequest.count()).toBe(0);
    expect(
      (await post("delete-request", { confirm: true }, cookie)).status,
    ).toBe(200);
    expect(await db.accountDeletionRequest.count()).toBe(1);
  });
  it("AUTH-HTTP-03 заблокированный с верным паролем не получает сессию, она удаляется сразу", async () => {
    await verified();
    await db.user.update({ where: { email }, data: { suspended: true } });
    const response = await post("login", { email, password });
    expect(response.status).toBe(401);
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    expect(await db.session.count({ where: { userId: user.id } })).toBe(0);
    // Ответ такой же, как при неверном пароле: блокировку по нему не узнать.
    await db.user.update({ where: { email }, data: { suspended: false } });
    const wrong = await post("login", { email, password: password + "x" });
    expect(((await wrong.json()) as { message: string }).message).toBe(
      ((await response.json()) as { message: string }).message,
    );
  });
});

// Заявка без регистрации (миграция 202612010001_guest_applications, решение владельца
// от 1 декабря 2026 года): имя и WhatsApp; телефон преподаватель видит только после
// одобрения; гость не входит на сайт и не получает писем.
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { db } from "./fixture-db";
import { createCatalogFixture } from "../scripts/catalog-fixture";
import { hashPassword } from "@/modules/auth/password";
import { handleAuth } from "@/modules/auth/http";
import {
  applicationCommand,
  applicationDetail,
  applicationList,
} from "@/modules/applications/service";
import { handleGuestApplication } from "@/modules/applications/guest-http";
import {
  GUEST_PENDING_LIMIT,
  GUEST_USER_NAME,
} from "@/modules/applications/guest";
import { POLICY_VERSION } from "@/modules/auth/policy";

if (
  process.env.RUN_DB_TESTS !== "1" ||
  new URL(process.env.DATABASE_URL!).pathname !== "/synyp_test" ||
  new URL(process.env.DATABASE_URL!).port !== "5434"
)
  throw new Error("Only isolated test DB");

const origin = "http://127.0.0.1:3000",
  password = "Synthetic-guest-only-2026",
  phone = "+77010000099";
let hashed = "",
  teacher = new Headers(),
  groups: { id: string; revisionId: string }[] = [];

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
function guestBody(over: Record<string, unknown> = {}) {
  return {
    groupId: groups[0]!.id,
    revisionId: groups[0]!.revisionId,
    requestId: randomUUID(),
    educationLevelId: "",
    name: "Айгерим",
    phone: "8 701 000 00 99",
    consent: true,
    website: "",
    ...over,
  };
}
async function guestApply(body: unknown, from = origin) {
  const r = await handleGuestApplication(
    new Request(origin + "/api/guest-applications", {
      method: "POST",
      headers: { Origin: from, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  return { status: r.status, body: (await r.json()) as { message: string } };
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
  const { teacherId } = await createCatalogFixture();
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
  groups = [];
  for (const slug of [2, 3, 4, 5, 6].map((n) => `demo-lesson-${n}`)) {
    const g = await db.group.findUniqueOrThrow({ where: { slug } });
    groups.push({ id: g.id, revisionId: g.publishedRevisionId! });
  }
});
afterAll(async () => {
  await db.$disconnect();
});

it("GUEST-01 заявка без регистрации: телефон только после одобрения, писем гостю нет", async () => {
  const sent = await guestApply(guestBody());
  expect(sent.status).toBe(200);
  expect(sent.body.message).toMatch(/WhatsApp/);
  const guest = await db.user.findFirstOrThrow({ where: { guest: true } });
  expect(guest).toMatchObject({
    role: "PARENT",
    emailVerified: false,
    phone,
    name: GUEST_USER_NAME,
  });
  expect(guest.email).toMatch(/@guest\.synyp\.invalid$/);
  const consents = await db.consentRecord.findMany({
    where: { userId: guest.id },
  });
  expect(consents.map((c) => c.purpose).sort()).toEqual([
    "GUEST_CONTACT_SHARING",
    "PERSONAL_DATA_PROCESSING",
    "TERMS_ACCEPTANCE",
  ]);
  expect((await db.application.findFirstOrThrow()).guestName).toBe("Айгерим");
  expect(consents.every((c) => c.policyVersion === POLICY_VERSION)).toBe(true);
  // Преподаватель получил письмо о новой заявке.
  expect(await db.outboxMessage.count()).toBe(1);

  const list = await applicationList(teacher);
  expect(list.items).toHaveLength(1);
  expect(list.items[0]!.relationship.parent).toEqual({
    name: "Айгерим",
    guest: true,
  });
  const id = list.items[0]!.id;
  const before = await applicationDetail(teacher, id);
  expect(before.guest).toBe(true);
  expect(before.parentName).toBe("Айгерим");
  expect(before.contact).toBeNull();
  const leak = JSON.stringify(before, (_, v) =>
    typeof v === "bigint" ? String(v) : v,
  );
  const at = leak.indexOf("0000099");
  expect(at < 0 ? "" : leak.slice(Math.max(0, at - 80), at + 20)).toBe("");

  await applicationCommand(teacher, { action: "approve", id, version: 0 });
  const after = await applicationDetail(teacher, id);
  expect(after.contact).toEqual({ email: null, phone });
  // Гостю письмо об одобрении не уходит: email у него нет.
  expect(await db.outboxMessage.count({ where: { subjectId: guest.id } })).toBe(
    0,
  );
  const en = await db.enrollment.findUniqueOrThrow({
    where: { applicationId: id },
    include: { relationship: true },
  });
  expect(en.status).toBe("ACTIVE");
  expect(en.relationship.parentId).toBe(guest.id);
});

it("GUEST-02 отказ не открывает телефон; повтор и тот же телефон — тот же гость", async () => {
  const body = guestBody();
  const first = await guestApply(body);
  expect(first.status).toBe(200);
  // Тот же запрос не создаёт вторую заявку.
  expect((await guestApply(body)).status).toBe(200);
  expect(await db.application.count()).toBe(1);
  // Вторая заявка в ту же группу, пока первая ждёт: ответ тот же, что у новой
  // заявки, но ничего не сохраняется.
  const again = await guestApply(guestBody({ name: "Другое Имя" }));
  expect(again).toEqual(first);
  expect(await db.application.count()).toBe(1);
  // Заявка в другую группу с того же телефона — тот же гость, имя своё в каждой
  // заявке: в другой группе преподаватель не узнает гостя по имени.
  expect(
    (
      await guestApply(
        guestBody({
          groupId: groups[1]!.id,
          revisionId: groups[1]!.revisionId,
          name: "Другое Имя",
          phone: "+7 701 000 00 99",
        }),
      )
    ).status,
  ).toBe(200);
  const guests = await db.user.findMany({ where: { guest: true } });
  expect(guests).toHaveLength(1);
  expect(guests[0]!.name).toBe(GUEST_USER_NAME);
  expect(
    (await db.application.findMany({ orderBy: { createdAt: "asc" } })).map(
      (a) => a.guestName,
    ),
  ).toEqual(["Айгерим", "Другое Имя"]);
  expect(
    (await applicationList(teacher)).items.map(
      (a) => a.relationship.parent.name,
    ),
  ).toEqual(["Другое Имя", "Айгерим"]);

  const app = await db.application.findFirstOrThrow({
    where: { relationship: { groupId: groups[0]!.id } },
  });
  await applicationCommand(teacher, {
    action: "reject",
    id: app.id,
    version: 0,
    reason: "NO_SEATS",
  });
  expect((await applicationDetail(teacher, app.id)).contact).toBeNull();
  // После отказа можно подать снова: связь (единица комиссии) та же.
  expect((await guestApply(guestBody())).status).toBe(200);
  expect(
    await db.parentGroupRelationship.count({
      where: { parentId: guests[0]!.id },
    }),
  ).toBe(2);
});

it("GUEST-03 проверка данных, ловушка для ботов и адрес сайта", async () => {
  const digits = await guestApply(guestBody({ name: "Айгерим 87010000000" }));
  expect(digits.status).toBe(400);
  expect(digits.body.message).toMatch(/только буквы/);
  for (const name of [
    "wa.me/77010000000",
    "aigerim.kz",
    "Айгерим телеграм",
    "insta aigerim",
    "Мама тг",
    "вк aigerim",
    "Айгерим инст",
    "Айгерим ٨٧٠",
    "八七零七",
  ])
    expect((await guestApply(guestBody({ name }))).status).toBe(400);
  expect((await guestApply(guestBody(), "http://evil.test")).status).toBe(403);
  // Бот заполнил скрытое поле: ответ обычный, но ничего не сохраняется.
  const bot = await guestApply(guestBody({ website: "http://spam.test" }));
  expect(bot.status).toBe(200);
  expect(await db.user.count({ where: { guest: true } })).toBe(0);
  expect(await db.application.count()).toBe(0);
  // Казахские буквы, апостроф и дефис допустимы; лишние пробелы сжимаются.
  const names = ["Әсел Қайратқызы", "O’Connor-Smith", "Ұлжан  Нұр"];
  for (const [n, name] of names.entries())
    expect(
      (
        await guestApply(
          guestBody({
            name,
            groupId: groups[n]!.id,
            revisionId: groups[n]!.revisionId,
          }),
        )
      ).status,
    ).toBe(200);
  expect(
    (await db.application.findMany({ orderBy: { createdAt: "asc" } })).map(
      (a) => a.guestName,
    ),
  ).toEqual(["Әсел Қайратқызы", "O’Connor-Smith", "Ұлжан Нұр"]);
});

it("GUEST-04 с одного телефона ждут ответа не больше лимита заявок", async () => {
  for (const g of groups.slice(0, GUEST_PENDING_LIMIT))
    expect(
      (await guestApply(guestBody({ groupId: g.id, revisionId: g.revisionId })))
        .status,
    ).toBe(200);
  const over = await guestApply(
    guestBody({
      groupId: groups[GUEST_PENDING_LIMIT]!.id,
      revisionId: groups[GUEST_PENDING_LIMIT]!.revisionId,
    }),
  );
  // Сверх лимита ответ тот же, но заявка не сохраняется.
  expect(over.status).toBe(200);
  expect(await db.application.count()).toBe(GUEST_PENDING_LIMIT);
  // Заявки старше 14 дней в лимит не входят.
  await db.application.updateMany({
    data: { createdAt: new Date(Date.now() - 15 * 86400000) },
  });
  expect(
    (
      await guestApply(
        guestBody({
          groupId: groups[GUEST_PENDING_LIMIT]!.id,
          revisionId: groups[GUEST_PENDING_LIMIT]!.revisionId,
        }),
      )
    ).status,
  ).toBe(200);
  expect(await db.application.count()).toBe(GUEST_PENDING_LIMIT + 1);
  // Другой телефон не затронут.
  expect(
    (
      await guestApply(
        guestBody({
          groupId: groups[GUEST_PENDING_LIMIT + 1]!.id,
          revisionId: groups[GUEST_PENDING_LIMIT + 1]!.revisionId,
          phone: "+77010000098",
        }),
      )
    ).status,
  ).toBe(200);
  // Заблокированный гость: ответ тот же, заявка не сохраняется.
  await db.user.updateMany({ where: { phone }, data: { suspended: true } });
  await db.application.updateMany({
    data: { status: "CANCELLED", decidedAt: new Date() },
  });
  await db.rateLimitBucket.deleteMany(); // суточный лимит номера здесь не проверяется
  const before = await db.application.count();
  expect((await guestApply(guestBody())).status).toBe(200);
  expect(await db.application.count()).toBe(before);
});

it("GUEST-05 база: гость не входит, отметку гостя приложение не меняет", async () => {
  expect((await guestApply(guestBody())).status).toBe(200);
  const guest = await db.user.findFirstOrThrow({ where: { guest: true } });
  await asRuntime(async (c) => {
    // Ни пароля, ни сессии, ни ссылок из писем у гостя быть не может.
    expect(
      await sqlCode(
        c,
        `INSERT INTO "Account" ("id","userId","accountId","providerId","password","createdAt","updatedAt") VALUES ($1,$2,$2,'credential','x',now(),now())`,
        [randomUUID(), guest.id],
      ),
    ).toBe("42501");
    expect(
      await sqlCode(
        c,
        `INSERT INTO "Session" ("id","token","userId","expiresAt","createdAt","updatedAt") VALUES ($1,$1,$2,now() + interval '1 day',now(),now())`,
        [randomUUID(), guest.id],
      ),
    ).toBe("42501");
    expect(
      await sqlCode(
        c,
        `INSERT INTO "ActionToken" ("id","userId","purpose","tokenHash","expiresAt") VALUES ($1,$2,'RESET_PASSWORD',$1,now() + interval '1 hour')`,
        [randomUUID(), guest.id],
      ),
    ).toBe("42501");
    // Отметку гостя приложение не меняет ни в одну сторону.
    expect(
      await sqlCode(c, `UPDATE "User" SET "guest" = false WHERE "id" = $1`, [
        guest.id,
      ]),
    ).toBe("42501");
    // Гость — только родитель без подтверждённого email.
    expect(
      await sqlCode(
        c,
        `UPDATE "User" SET "emailVerified" = true WHERE "id" = $1`,
        [guest.id],
      ),
    ).toBe("23514");
    expect(
      await sqlCode(
        c,
        `INSERT INTO "User" ("id","name","email","role","guest","updatedAt") VALUES ($1,'x',$1 || '@example.test','TEACHER',true,now())`,
        [randomUUID()],
      ),
    ).toBe("23514");
    // Один гость на телефон.
    expect(
      await sqlCode(
        c,
        `INSERT INTO "User" ("id","name","email","role","phone","guest","updatedAt") VALUES ($1,'x',$1 || '@guest.synyp.invalid','PARENT',$2,true,now())`,
        [randomUUID(), phone],
      ),
    ).toBe("23505");
  });
  // Зарегистрированный родитель с тем же телефоном — отдельный пользователь.
  await db.user.create({
    data: {
      email: "same-phone@example.test",
      name: "Synthetic adult",
      phone,
      emailVerified: true,
    },
  });
  expect(await db.user.count({ where: { phone } })).toBe(2);
});

it("GUEST-06 ошибка группы отвечает одинаково для нового, ожидающего и заблокированного телефона", async () => {
  // Аудит безопасности 4 декабря 2026 года: проверки телефона шли раньше проверок
  // группы, и неверная редакция давала 200 для телефона с заявкой и 409 для нового.
  const waiting = "+77010000097",
    blocked = "+77010000096",
    fresh = "+77010000095";
  expect((await guestApply(guestBody({ phone: waiting }))).status).toBe(200);
  expect(
    (
      await guestApply(
        guestBody({
          phone: blocked,
          groupId: groups[1]!.id,
          revisionId: groups[1]!.revisionId,
        }),
      )
    ).status,
  ).toBe(200);
  await db.user.updateMany({
    where: { phone: blocked },
    data: { suspended: true },
  });
  const stored = await db.application.count();
  const probes = [
    { revisionId: randomUUID() }, // условия группы «изменились»
    { educationLevelId: randomUUID() }, // несуществующий уровень
    { groupId: randomUUID() }, // нет такой открытой группы
  ];
  for (const probe of probes) {
    const answers = [];
    for (const p of [fresh, waiting, blocked])
      answers.push(await guestApply(guestBody({ ...probe, phone: p })));
    expect(answers[0]!.status).not.toBe(200);
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
  }
  expect(await db.application.count()).toBe(stored);
  // Ошибка откатывает и создание гостя: новый телефон не остаётся в базе.
  expect(await db.user.count({ where: { phone: fresh } })).toBe(0);
});

it("GUEST-07 один клиент не закрывает гостевую форму для всех (адрес от прокси)", async () => {
  // Аудит безопасности 4 декабря 2026 года: общий бюджет 120 заявок за 15 минут на весь
  // сайт позволял одному скрипту закрыть форму всем гостям.
  const send = (ip: string, phoneNumber: string) =>
    handleGuestApplication(
      new Request(origin + "/api/guest-applications", {
        method: "POST",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          "X-Synyp-Client-Ip": ip,
        },
        body: JSON.stringify(guestBody({ phone: phoneNumber })),
      }),
    ).then((r) => r.status);
  process.env.SYNYP_CLIENT_IP_HEADER = "x-synyp-client-ip";
  try {
    for (let i = 0; i < 20; i++)
      expect(
        await send("203.0.113.10", `+7701100${String(i).padStart(4, "0")}`),
      ).toBe(200);
    expect(await send("203.0.113.10", "+77012000001")).toBe(429);
    expect(await send("203.0.113.11", "+77012000002")).toBe(200);
  } finally {
    delete process.env.SYNYP_CLIENT_IP_HEADER;
  }
});

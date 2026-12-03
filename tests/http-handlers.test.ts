// HTTP-обработчики панели администратора и кабинета преподавателя (synyp_test):
// успешный путь через HTTP, отказы по методу, типу, JSON, полям и ролям.
// tests/admin.test.ts и tests/teaching.test.ts вызывают в основном сервисы напрямую.
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "./fixture-db";
import { enrollTestAdmin } from "./mfa-helper";
import { hashPassword } from "@/modules/auth/password";
import { handleAuth } from "@/modules/auth/http";
import { handleAdmin } from "@/modules/admin/http";
import { adminCommand } from "@/modules/admin/service";
import { handleTeaching } from "@/modules/teaching/http";
import { teachingCommand } from "@/modules/teaching/service";
import { groupFieldErrors } from "@/modules/teaching/validation";

if (
  process.env.RUN_DB_TESTS !== "1" ||
  new URL(process.env.DATABASE_URL!).pathname !== "/synyp_test" ||
  new URL(process.env.DATABASE_URL!).port !== "5434"
)
  throw new Error("Только тестовая БД.");

const origin = "http://127.0.0.1:3000",
  password = "Synthetic-http-handlers-2026";
let hashed = "",
  admin = new Headers(),
  teacher = new Headers(),
  parent = new Headers(),
  adminId = "",
  parentId = "",
  subjectId = "",
  cityId = "";

beforeAll(async () => {
  hashed = await hashPassword(password);
});
beforeEach(async () => {
  await db.$executeRawUnsafe(
    'TRUNCATE "User","Category","City","EducationLevel","ExamType","RateLimitBucket","AuditEvent","OutboxMessage" CASCADE',
  );
  for (const role of ["ADMIN", "TEACHER", "PARENT"] as const) {
    const email = `http-${role.toLowerCase()}@example.test`;
    const id = randomUUID();
    await db.user.create({
      data: {
        id,
        name: "Synthetic",
        phone: "+77000000021",
        email,
        emailVerified: true,
        role,
        ...(role === "TEACHER"
          ? { teacherProfile: { create: { displayName: "Synthetic" } } }
          : {}),
        accounts: {
          create: { providerId: "credential", accountId: id, password: hashed },
        },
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
    const h = new Headers({
      Cookie: r.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; "),
    });
    if (role === "ADMIN") {
      [admin, adminId] = [h, id];
      await enrollTestAdmin(h);
    } else if (role === "TEACHER") teacher = h;
    else [parent, parentId] = [h, id];
  }
  const category = await db.category.create({
    data: { slug: "http-category", name: "Синтетическая категория" },
  });
  subjectId = (
    await db.subject.create({
      data: {
        slug: "http-subject",
        name: "Синтетический предмет",
        description: "Синтетическое описание",
        categoryId: category.id,
      },
    })
  ).id;
  cityId = (
    await db.city.create({
      data: {
        slug: "http-city",
        name: "Синтетический город",
        description: "Синтетическое описание",
      },
    })
  ).id;
});
afterAll(async () => db.$disconnect());

const request = (
  url: string,
  who: Headers,
  body: BodyInit,
  headers: Record<string, string> = {},
) =>
  new Request(origin + url, {
    method: "POST",
    headers: {
      ...Object.fromEntries(who),
      Origin: origin,
      "Content-Type": "application/json",
      ...headers,
    },
    body,
  });
const answer = async (r: Response) => ({
  status: r.status,
  message: ((await r.json()) as { message: string }).message,
});

it("ADMIN-HTTP-01 блокировка через HTTP: успех, отзыв сессий, причины и ADMIN под защитой", async () => {
  const target = await db.user.findUniqueOrThrow({ where: { id: parentId } });
  const suspend = (over: Record<string, unknown> = {}) =>
    JSON.stringify({
      action: "user-status",
      id: parentId,
      expectedUpdatedAt: target.updatedAt.toISOString(),
      suspended: true,
      reason: "POLICY_VIOLATION",
      ...over,
    });
  expect(
    await answer(
      await handleAdmin(
        request("/api/admin", admin, suspend({ reason: "RESTORED" })),
      ),
    ),
  ).toMatchObject({ status: 400 });
  expect(
    await answer(
      await handleAdmin(
        request(
          "/api/admin",
          admin,
          suspend({ expectedUpdatedAt: new Date(0).toISOString() }),
        ),
      ),
    ),
  ).toMatchObject({ status: 409 });
  const ok = await handleAdmin(request("/api/admin", admin, suspend()));
  expect(ok.status).toBe(200);
  expect(ok.headers.get("Cache-Control")).toBe("no-store");
  expect(((await ok.json()) as { message: string }).message).toBe(
    "Действие выполнено.",
  );
  expect(
    (await db.user.findUniqueOrThrow({ where: { id: parentId } })).suspended,
  ).toBe(true);
  expect(await db.session.count({ where: { userId: parentId } })).toBe(0);
  expect(
    await db.auditEvent.count({
      where: { actorId: adminId, targetId: parentId },
    }),
  ).toBeGreaterThan(0);
  const self = await db.user.findUniqueOrThrow({ where: { id: adminId } });
  expect(
    (
      await handleAdmin(
        request(
          "/api/admin",
          admin,
          suspend({
            id: adminId,
            expectedUpdatedAt: self.updatedAt.toISOString(),
          }),
        ),
      )
    ).status,
  ).toBe(403);
});

it("ADMIN-HTTP-02 метод, тип, JSON, поля и роли", async () => {
  expect(
    (await handleAdmin(new Request(origin + "/api/admin", { method: "GET" })))
      .status,
  ).toBe(405);
  expect(
    (
      await handleAdmin(
        request("/api/admin", admin, "{}", { "Content-Type": "text/plain" }),
      )
    ).status,
  ).toBe(415);
  expect(
    await answer(await handleAdmin(request("/api/admin", admin, "{x"))),
  ).toMatchObject({
    status: 400,
    message: expect.stringContaining("Некорректный JSON"),
  });
  expect(
    await answer(
      await handleAdmin(
        request("/api/admin", admin, JSON.stringify({ action: "nope" })),
      ),
    ),
  ).toEqual({
    status: 400,
    message: "Проверьте поля, причину и подтверждение проверки.",
  });
  for (const who of [teacher, parent, new Headers()])
    expect([401, 403]).toContain(
      (
        await handleAdmin(
          request(
            "/api/admin",
            who,
            JSON.stringify({ action: "seed-taxonomies", confirm: true }),
          ),
        )
      ).status,
    );
  // Отказы ничего не пишут в аудит (там уже есть подтверждение MFA администратора).
  const audited = await db.auditEvent.count({ where: { actorId: adminId } });
  // Причина должна соответствовать решению: одобрение — только APPROVED_CONTENT.
  await expect(
    adminCommand(admin, {
      action: "review",
      kind: "group",
      id: randomUUID(),
      version: 0,
      revisionId: randomUUID(),
      decision: "approve",
      reason: "CONTACTS",
      checked: true,
    }),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    adminCommand(admin, {
      action: "deletion",
      id: randomUUID(),
      expectedUpdatedAt: new Date().toISOString(),
      status: "REJECTED",
      reason: "REQUEST_REVIEW",
    }),
  ).rejects.toMatchObject({
    status: 400,
    message: "Выберите причину обработки запроса.",
  });
  expect(await db.auditEvent.count({ where: { actorId: adminId } })).toBe(
    audited,
  );
});

const group = (over: Record<string, unknown> = {}) => ({
  title: "Синтетическая группа HTTP",
  description:
    "Синтетическое подробное описание учебной программы без контактной информации.",
  subjectId,
  levelId: "",
  examId: "",
  format: "ONLINE",
  cityId: "",
  venue: "",
  teachingLanguage: "Русский",
  timezone: "Asia/Almaty",
  startDate: "2027-02-01",
  monthlyPrice: "15000",
  capacity: 6,
  schedule: [{ weekday: 2, startMinute: 1080, endMinute: 1140 }],
  ...over,
});

it("TEACH-HTTP-01 создание группы через HTTP и понятный список полей с ошибками", async () => {
  const ok = await handleTeaching(
    request(
      "/api/teaching",
      teacher,
      JSON.stringify({ action: "create", data: group() }),
    ),
  );
  expect(ok.status).toBe(200);
  const created = (await ok.json()) as { id: string; message: string };
  expect(created.message).toBe("Изменения сохранены.");
  expect(
    (await db.group.findUniqueOrThrow({ where: { id: created.id } })).status,
  ).toBe("DRAFT");
  const fields = async (data: Record<string, unknown>) =>
    answer(
      await handleTeaching(
        request(
          "/api/teaching",
          teacher,
          JSON.stringify({ action: "create", data: group(data) }),
        ),
      ),
    );
  expect(await fields({ format: "OFFLINE" })).toEqual({
    status: 400,
    message: "Проверьте поля: город.",
  });
  expect(await fields({ cityId, venue: "Аудитория" })).toEqual({
    status: 400,
    message: "Проверьте поля: место занятий.",
  });
  expect(
    (
      await fields({
        schedule: [
          { weekday: 1, startMinute: 600, endMinute: 600 },
          { weekday: 3, startMinute: 600, endMinute: 700 },
          { weekday: 3, startMinute: 650, endMinute: 720 },
        ],
      })
    ).message,
  ).toBe(
    "Проверьте поля: расписание: время окончания позже начала, без пересечений.",
  );
  expect(
    (await fields({ title: "abc", lessonPrice: "0", capacity: 0 })).message,
  ).toBe(
    "Проверьте поля: название (5–120 символов); цена занятия больше нуля; вместимость (1–1000).",
  );
  // Офлайн-группа с городом и местом проходит.
  expect(
    await teachingCommand(teacher, {
      action: "create",
      data: group({ format: "OFFLINE", cityId, venue: "Аудитория 1" }),
    }),
  ).toHaveProperty("id");
  expect(await db.group.count()).toBe(2);
});

it("TEACH-HTTP-02 метод, тип, JSON и роли", async () => {
  expect(
    (
      await handleTeaching(
        new Request(origin + "/api/teaching", { method: "PUT" }),
      )
    ).status,
  ).toBe(405);
  expect(
    (
      await handleTeaching(
        request("/api/teaching", teacher, "{}", {
          "Content-Type": "text/plain",
        }),
      )
    ).status,
  ).toBe(415);
  expect(
    await answer(await handleTeaching(request("/api/teaching", teacher, "]"))),
  ).toMatchObject({ status: 400 });
  for (const who of [parent, admin])
    expect(
      (
        await handleTeaching(
          request(
            "/api/teaching",
            who,
            JSON.stringify({ action: "create", data: group() }),
          ),
        )
      ).status,
    ).toBe(403);
  expect(await db.group.count()).toBe(0);
});

it("TEACH-FIELDS неизвестные пути получают общее имя без повторов", () => {
  expect(
    groupFieldErrors([
      { path: ["data", "unknown"] },
      { path: ["data", "other"] },
      { path: ["data", "title"] },
    ]),
  ).toBe("Проверьте поля: данные формы; название (5–120 символов).");
});

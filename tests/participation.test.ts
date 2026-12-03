// Заявки и участие (synyp_test): кто чей телефон и email видит, все переходы статусов,
// фильтры списков, форма гостевой заявки и HTTP-обработчики. Дополняет
// tests/applications.test.ts и tests/guest-applications.test.ts случаями, которых там нет.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "./fixture-db";
import { createCatalogFixture } from "../scripts/catalog-fixture";
import { hashPassword } from "@/modules/auth/password";
import { handleAuth } from "@/modules/auth/http";
import {
  applicationCommand,
  applicationDetail,
  applicationList,
  publicApplicationForm,
} from "@/modules/applications/service";
import { handleApplications } from "@/modules/applications/http";
import { handleGuestApplication } from "@/modules/applications/guest-http";
import { LANG_HINT } from "@/i18n/core";

if (
  process.env.RUN_DB_TESTS !== "1" ||
  !process.env.DATABASE_URL?.endsWith("/synyp_test")
)
  throw new Error("Только изолированная PostgreSQL.");

const origin = "http://127.0.0.1:3000",
  password = "Synthetic-participation-only-2026",
  teacherEmail = "catalog-fixture@example.test",
  teacherPhone = "+77000000000",
  parentEmail = "first-participation@example.test",
  parentPhone = "+77000000011";
let hashed = "",
  teacherId = "",
  parentId = "",
  groupId = "",
  revisionId = "",
  teacher = new Headers(),
  parent = new Headers(),
  second = new Headers(),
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
beforeEach(async () => {
  await db.$executeRawUnsafe(
    'TRUNCATE "OutboxMessage","User","Category","City","EducationLevel","ExamType","RateLimitBucket","AuditEvent" CASCADE',
  );
  process.env.CATALOG_DEMO_MODE = "false";
  teacherId = (await createCatalogFixture()).teacherId;
  await db.group.updateMany({ data: { isDemo: false } });
  await db.teacherProfile.updateMany({ data: { isDemo: false } });
  teacher = await login(teacherId, teacherEmail);
  for (const [name, role, phone] of [
    ["first", "PARENT", parentPhone],
    ["second", "PARENT", "+77000000012"],
    ["outsider", "TEACHER", "+77000000013"],
  ] as const) {
    const email = `${name}-participation@example.test`;
    const u = await db.user.create({
      data: {
        name: `Synthetic ${name}`,
        email,
        phone,
        emailVerified: true,
        role,
        ...(role === "TEACHER"
          ? { teacherProfile: { create: { displayName: "Outsider" } } }
          : {}),
      },
    });
    const h = await login(u.id, email);
    if (name === "first") [parent, parentId] = [h, u.id];
    if (name === "second") second = h;
    if (name === "outsider") outsider = h;
  }
  const g = await db.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-2" },
  });
  groupId = g.id;
  revisionId = g.publishedRevisionId!;
});
afterAll(async () => {
  await db.$disconnect();
});

const applyBody = (over: Record<string, unknown> = {}) => ({
  action: "apply",
  groupId,
  revisionId,
  requestId: randomUUID(),
  educationLevelId: "",
  contactConsent: true,
  ...over,
});
const apply = async (h = parent) =>
  (await applicationCommand(h, applyBody())).id;
const version = async (id: string) =>
  (await db.application.findUniqueOrThrow({ where: { id } })).version;
const act = async (h: Headers, id: string, action: string, reason?: string) =>
  applicationCommand(h, {
    action,
    id,
    version: await version(id),
    ...(reason ? { reason } : {}),
  });
const status = (p: Promise<unknown>) =>
  p.then(
    () => 200,
    (e: { status?: number }) => e.status ?? 500,
  );

describe("Обмен контактами после одобрения", () => {
  it("CONTACT-01 до одобрения ничего; после — родитель видит email и телефон преподавателя, преподаватель — родителя", async () => {
    const id = await apply();
    for (const h of [parent, teacher])
      expect((await applicationDetail(h, id)).contact).toBeNull();
    await act(teacher, id, "approve");
    expect((await applicationDetail(parent, id)).contact).toEqual({
      email: teacherEmail,
      phone: teacherPhone,
    });
    const seen = await applicationDetail(teacher, id);
    expect(seen.contact).toEqual({ email: parentEmail, phone: parentPhone });
    expect(seen.parentName).toBe("Synthetic first");
    // Родителю имя преподавателя-пользователя не нужно: только публичная карточка.
    expect((await applicationDetail(parent, id)).parentName).toBeNull();
  });

  it("CONTACT-02 чужой родитель и чужой преподаватель не видят заявку вовсе", async () => {
    const id = await apply();
    await act(teacher, id, "approve");
    for (const h of [second, outsider])
      expect(await status(applicationDetail(h, id))).toBe(404);
    expect((await applicationList(second)).total).toBe(0);
    expect((await applicationList(outsider)).total).toBe(0);
  });

  it("CONTACT-03 блокировка любой стороны или неподтверждённый email закрывают контакты обеим", async () => {
    const id = await apply();
    await act(teacher, id, "approve");
    await db.user.update({
      where: { id: teacherId },
      data: { suspended: true },
    });
    expect((await applicationDetail(parent, id)).contact).toBeNull();
    await db.user.update({
      where: { id: teacherId },
      data: { suspended: false },
    });
    await db.user.update({
      where: { id: parentId },
      data: { suspended: true },
    });
    expect((await applicationDetail(teacher, id)).contact).toBeNull();
    await db.user.update({
      where: { id: parentId },
      data: { suspended: false, emailVerified: false },
    });
    // Неподтверждённый родитель не входит сам, и преподаватель его контактов не видит.
    expect(await status(applicationDetail(parent, id))).toBe(401);
    expect((await applicationDetail(teacher, id)).contact).toBeNull();
  });

  it("CONTACT-04 отказ, отмена ожидающей и завершение участия контакты не открывают", async () => {
    const rejected = await apply();
    await act(teacher, rejected, "reject", "NO_SEATS");
    const cancelled = await apply();
    await act(parent, cancelled, "cancel-pending");
    for (const id of [rejected, cancelled])
      for (const h of [parent, teacher])
        expect((await applicationDetail(h, id)).contact).toBeNull();
    const done = await apply();
    await act(teacher, done, "approve");
    await act(teacher, done, "complete", "COURSE_COMPLETED");
    for (const h of [parent, teacher])
      expect((await applicationDetail(h, done)).contact).toBeNull();
  });
});

describe("Переходы статусов участия", () => {
  it("STATE-01 отказ записывает причину; повтор отказа и одобрение после отказа — 409", async () => {
    const id = await apply();
    await act(teacher, id, "reject", "LEVEL_MISMATCH");
    const app = await db.application.findUniqueOrThrow({ where: { id } });
    expect(app).toMatchObject({
      status: "REJECTED",
      decisionReason: "LEVEL_MISMATCH",
      version: 1,
    });
    expect(app.decidedAt).not.toBeNull();
    expect(await status(act(teacher, id, "reject", "OTHER"))).toBe(409);
    await expect(act(teacher, id, "approve")).rejects.toMatchObject({
      status: 409,
      message: "Заявка уже обработана.",
    });
    expect(await db.enrollment.count()).toBe(0);
    // После отказа можно подать новую заявку в ту же группу.
    expect(await apply()).not.toBe(id);
  });

  it("STATE-02 отмена участия: только из активного, один раз, и подтверждает её преподаватель", async () => {
    const id = await apply();
    await expect(
      act(parent, id, "request-cancellation", "SCHEDULE_CHANGED"),
    ).rejects.toMatchObject({ status: 409, message: "Нет активного участия." });
    await expect(
      act(teacher, id, "confirm-cancellation", "OTHER"),
    ).rejects.toMatchObject({ status: 409 });
    await act(teacher, id, "approve");
    await expect(
      act(teacher, id, "confirm-cancellation", "OTHER"),
    ).rejects.toMatchObject({
      status: 409,
      message: "Нет запроса отмены от родителя.",
    });
    await act(parent, id, "request-cancellation", "SCHEDULE_CHANGED");
    await expect(
      act(parent, id, "request-cancellation", "SCHEDULE_CHANGED"),
    ).rejects.toMatchObject({
      status: 409,
      message: "Запрос отмены уже отправлен или участие завершено.",
    });
    await expect(
      act(teacher, id, "complete", "COURSE_COMPLETED"),
    ).rejects.toMatchObject({ status: 409 });
    // Родитель не может сам подтвердить отмену, преподаватель не может её запросить.
    expect(await status(act(parent, id, "confirm-cancellation", "OTHER"))).toBe(
      403,
    );
    expect(
      await status(act(teacher, id, "request-cancellation", "OTHER")),
    ).toBe(403);
    await act(teacher, id, "confirm-cancellation", "NO_LONGER_NEEDED");
    const en = await db.enrollment.findUniqueOrThrow({
      where: { applicationId: id },
      include: { events: { orderBy: { createdAt: "asc" } } },
    });
    expect(en.status).toBe("CANCELLED");
    expect(en.cancellationReason).toBe("SCHEDULE_CHANGED");
    expect(en.endedReason).toBe("NO_LONGER_NEEDED");
    expect(en.events.map((e) => e.action)).toEqual([
      "APPROVED",
      "CANCELLATION_REQUESTED",
      "CANCELLED",
    ]);
    expect(await status(act(teacher, id, "complete", "COURSE_COMPLETED"))).toBe(
      409,
    );
  });

  it("STATE-03 устаревшая версия, чужие действия и роли отклоняются без изменений", async () => {
    const id = await apply();
    expect(
      await status(
        applicationCommand(teacher, { action: "approve", id, version: 5 }),
      ),
    ).toBe(409);
    expect(await status(act(parent, id, "approve"))).toBe(403);
    expect(await status(act(outsider, id, "approve"))).toBe(404);
    expect(await status(act(second, id, "cancel-pending"))).toBe(404);
    expect(await status(applicationCommand(teacher, applyBody()))).toBe(403);
    expect(
      await status(
        applicationCommand(teacher, {
          action: "approve",
          id: randomUUID(),
          version: 0,
        }),
      ),
    ).toBe(404);
    expect(
      await db.application.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({ status: "PENDING", version: 0 });
    expect(
      await db.auditEvent.count({ where: { action: "application.approve" } }),
    ).toBe(0);
  });

  it("STATE-04 новая заявка при активном участии, чужой requestId, неизвестный уровень и нет мест", async () => {
    const id = await apply();
    await act(teacher, id, "approve");
    await expect(apply()).rejects.toMatchObject({
      status: 409,
      message: "Вы уже участвуете в этой группе.",
    });
    const body = applyBody();
    const own = await applicationCommand(second, body);
    // Тот же requestId другого родителя — не повтор, а конфликт; заявка не создаётся.
    await expect(applicationCommand(parent, body)).rejects.toMatchObject({
      status: 409,
      message: "Идентификатор запроса уже использован.",
    });
    expect((await applicationCommand(second, body)).id).toBe(own.id);
    await act(second, own.id, "cancel-pending");
    await expect(
      applicationCommand(second, applyBody({ educationLevelId: randomUUID() })),
    ).rejects.toMatchObject({
      status: 400,
      message: "Выберите существующий уровень.",
    });
    await db.group.update({
      where: { id: groupId },
      data: { externallyOccupiedSeats: 7 },
    });
    await expect(applicationCommand(second, applyBody())).rejects.toMatchObject(
      { status: 409, message: "Свободных мест пока нет." },
    );
  });

  it("STATE-05 списки: «новые» — ожидающие, «ученики» — одобренные; страницы по 20", async () => {
    const pending = await apply();
    const approved = await apply(second);
    await act(teacher, approved, "approve");
    const ids = async (filter: string) =>
      (await applicationList(teacher, 1, filter)).items.map((a) => a.id);
    expect(await ids("new")).toEqual([pending]);
    expect(await ids("students")).toEqual([approved]);
    expect((await ids("all")).sort()).toEqual([pending, approved].sort());
    expect((await applicationList(teacher, 2)).items).toEqual([]);
    expect((await applicationList(parent, 1, "students")).total).toBe(0);
    expect((await applicationList(second, 1, "students")).total).toBe(1);
  });
});

describe("Форма гостевой заявки и HTTP", () => {
  it("FORM-01 публичная форма отдаёт группу и уровни; черновик, неизвестная и демо-группа — 404", async () => {
    const form = await publicApplicationForm("demo-lesson-2");
    expect(form.group).toMatchObject({ id: groupId, revisionId });
    expect(typeof form.group.availableSeats).toBe("number");
    expect(form.levels.length).toBeGreaterThan(0);
    expect(
      JSON.stringify(form, (_, v) => (typeof v === "bigint" ? String(v) : v)),
    ).not.toMatch(/@|\+7700/);
    for (const slug of ["demo-lesson-12", "no-such-group"])
      expect(await status(publicApplicationForm(slug))).toBe(404);
    await db.group.update({
      where: { slug: "demo-lesson-2" },
      data: { isDemo: true },
    });
    process.env.CATALOG_DEMO_MODE = "true";
    // Заявки в демо-группы не принимаются даже в демо-режиме каталога.
    expect(await status(publicApplicationForm("demo-lesson-2"))).toBe(404);
  });

  const post = (body: BodyInit, headers: Record<string, string> = {}) =>
    new Request(origin + "/api/applications", {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        ...Object.fromEntries(parent),
        ...headers,
      },
      body,
    });
  const answer = async (r: Response) => ({
    status: r.status,
    message: ((await r.json()) as { message: string }).message,
  });

  it("HTTP-01 заявки: метод, тип, JSON, поля, успех и сообщения на казахском", async () => {
    expect(
      (
        await handleApplications(
          new Request(origin + "/api/applications", { method: "GET" }),
        )
      ).status,
    ).toBe(405);
    expect(
      (await handleApplications(post("{}", { "Content-Type": "text/plain" })))
        .status,
    ).toBe(415);
    const bad = await answer(await handleApplications(post("{oops")));
    expect(bad.status).toBe(400);
    const fields = await answer(
      await handleApplications(
        post(JSON.stringify(applyBody({ childName: "Запрещено" }))),
      ),
    );
    expect(fields).toEqual({
      status: 400,
      message:
        "Проверьте данные и согласие на передачу контактов. Неизвестные поля запрещены.",
    });
    const kk = await answer(
      await handleApplications(
        post(JSON.stringify(applyBody({ contactConsent: false })), {
          [LANG_HINT]: "kk",
        }),
      ),
    );
    expect(kk.status).toBe(400);
    expect(kk.message).not.toBe(fields.message);
    const ok = await handleApplications(post(JSON.stringify(applyBody())));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Cache-Control")).toBe("no-store");
    const okBody = (await ok.json()) as { id: string; message: string };
    expect(okBody.message).toBe("Действие выполнено.");
    expect(await db.application.count({ where: { id: okBody.id } })).toBe(1);
    // Ошибка предметной области идёт через describeError: что случилось и что делать.
    const again = await answer(
      await handleApplications(post(JSON.stringify(applyBody()))),
    );
    expect(again.status).toBe(409);
    expect(again.message).toContain("ожидающая заявка");
  });

  it("HTTP-02 гостевая форма: метод, тип, JSON и неизвестные поля без утечки подробностей", async () => {
    const guest = (body: BodyInit, headers: Record<string, string> = {}) =>
      handleGuestApplication(
        new Request(origin + "/api/guest-applications", {
          method: "POST",
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
            ...headers,
          },
          body,
        }),
      );
    expect(
      (
        await handleGuestApplication(
          new Request(origin + "/api/guest-applications"),
        )
      ).status,
    ).toBe(405);
    expect((await guest("{}", { "Content-Type": "text/plain" })).status).toBe(
      415,
    );
    expect((await guest("not json")).status).toBe(400);
    expect((await guest("x".repeat(5000))).status).toBe(413);
    const unknown = await answer(
      await guest(
        JSON.stringify({
          groupId,
          revisionId,
          requestId: randomUUID(),
          educationLevelId: "",
          name: "Айгерим",
          phone: "+77010000077",
          consent: true,
          website: "",
          email: "extra@example.test",
        }),
      ),
    );
    expect(unknown).toEqual({
      status: 400,
      message: "Проверьте данные формы и отправьте её ещё раз.",
    });
    expect(await db.application.count()).toBe(0);
  });
});

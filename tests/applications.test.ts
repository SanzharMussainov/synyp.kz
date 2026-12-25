import { beforeAll, beforeEach, afterAll, it, expect, describe } from "vitest";
import { createDecipheriv, randomUUID } from "node:crypto";
import { db } from "./fixture-db";
import { createCatalogFixture } from "../scripts/catalog-fixture";
import { hashPassword } from "@/modules/auth/password";
import { handleAuth } from "@/modules/auth/http";
import {
  applicationCommand,
  applicationDetail,
  applicationFormData,
  applicationList,
} from "@/modules/applications/service";
import { handleApplications } from "@/modules/applications/http";
import { teachingCommand } from "@/modules/teaching/service";
import { publicGroup } from "@/modules/catalog/service";
import { limit } from "@/modules/auth/rate-limit";
if (
  process.env.RUN_DB_TESTS !== "1" ||
  !process.env.DATABASE_URL?.endsWith("/synyp_test")
)
  throw new Error("Только изолированная PostgreSQL.");
const origin = "http://127.0.0.1:3000",
  password = "Synthetic-applications-only-2026";
let hashed = "",
  teacherId = "",
  parentId = "",
  groupId = "",
  revisionId = "",
  teacher = new Headers(),
  parent = new Headers(),
  second = new Headers(),
  outsider = new Headers(),
  admin = new Headers();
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
    'TRUNCATE "User", "Category", "City", "EducationLevel", "ExamType", "RateLimitBucket", "AuditEvent" CASCADE',
  );
  await db.commissionPolicy.update({
    where: { key: "default" },
    data: { rateBps: 1000, qualifyingMonthLimit: 3 },
  });
  teacherId = (await createCatalogFixture()).teacherId;
  await db.group.updateMany({ data: { isDemo: false } });
  await db.teacherProfile.updateMany({ data: { isDemo: false } });
  teacher = await login(teacherId, "catalog-fixture@example.test");
  for (const [name, role] of [
    ["first", "PARENT"],
    ["second", "PARENT"],
    ["outsider", "TEACHER"],
    ["admin", "ADMIN"],
  ] as const) {
    const email = `${name}-applications@example.test`;
    const u = await db.user.create({
      data: {
        name: "Synthetic adult",
        email,
        phone: "+77000000001",
        emailVerified: true,
        role,
        ...(role === "TEACHER"
          ? {
              teacherProfile: { create: { displayName: "Synthetic outsider" } },
            }
          : {}),
      },
    });
    const h = await login(u.id, email);
    if (name === "first") {
      parent = h;
      parentId = u.id;
    }
    if (name === "second") second = h;
    if (name === "outsider") outsider = h;
    if (name === "admin") admin = h;
  }
  const g = await db.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-2" },
  });
  groupId = g.id;
  revisionId = g.publishedRevisionId!;
});
afterAll(async () => {
  await db.commissionPolicy.update({
    where: { key: "default" },
    data: { rateBps: 1000, qualifyingMonthLimit: 3 },
  });
  await db.$disconnect();
});
const payload = () => ({
  action: "apply",
  groupId,
  revisionId,
  requestId: randomUUID(),
  educationLevelId: "",
  contactConsent: true,
});
const apply = (h = parent) => applicationCommand(h, payload());
const approve = (id: string) =>
  applicationCommand(teacher, { action: "approve", id, version: 0 });
describe("Заявки и зачисления — PostgreSQL", () => {
  it("создаёт заявку без данных детей и повторяет requestId без дубля", async () => {
    const p = payload();
    const results = await Promise.all([
      applicationCommand(parent, p),
      applicationCommand(parent, p),
    ]);
    expect(results[0]?.id).toBe(results[1]?.id);
    expect(await db.application.count()).toBe(1);
    expect(
      (await db.parentGroupRelationship.findFirstOrThrow()).commissionRateBps,
    ).toBeNull();
    await expect(apply()).rejects.toMatchObject({ status: 409 });
    expect((await applicationList(parent)).total).toBe(1);
    expect((await applicationList(second)).total).toBe(0);
    await expect(
      applicationCommand(second, { ...payload(), childName: "Forbidden" }),
    ).rejects.toThrow();
    await expect(
      applicationCommand(second, { ...payload(), contactConsent: false }),
    ).rejects.toThrow();
  });
  it("скрывает контакты до одобрения и после завершения, но не в ожидании отмены", async () => {
    const { id } = await apply();
    expect((await applicationDetail(parent, id)).contact).toBeNull();
    expect((await applicationDetail(teacher, id)).contact).toBeNull();
    await approve(id);
    expect((await applicationDetail(parent, id)).contact?.email).toBe(
      "catalog-fixture@example.test",
    );
    expect((await applicationDetail(teacher, id)).contact?.email).toBe(
      "first-applications@example.test",
    );
    const before = (await publicGroup("demo-lesson-2"))!.availableSeats;
    await applicationCommand(parent, {
      action: "request-cancellation",
      id,
      version: 1,
      reason: "SCHEDULE_CHANGED",
    });
    expect((await publicGroup("demo-lesson-2"))?.availableSeats).toBe(before);
    expect((await applicationDetail(parent, id)).contact).not.toBeNull();
    await applicationCommand(teacher, {
      action: "confirm-cancellation",
      id,
      version: 2,
      reason: "NO_LONGER_NEEDED",
    });
    expect((await publicGroup("demo-lesson-2"))?.availableSeats).toBe(
      before + 1,
    );
    expect((await applicationDetail(parent, id)).contact).toBeNull();
    expect((await applicationDetail(teacher, id)).contact).toBeNull();
    expect(await db.enrollmentEvent.count()).toBe(3);
    expect(
      (await db.application.findUniqueOrThrow({ where: { id } })).status,
    ).toBe("APPROVED");
  });
  it("повторное зачисление сохраняет связь и первый снимок комиссии", async () => {
    const first = await apply();
    await approve(first.id);
    await applicationCommand(teacher, {
      action: "complete",
      id: first.id,
      version: 1,
      reason: "COURSE_COMPLETED",
    });
    await db.commissionPolicy.update({
      where: { key: "default" },
      data: { rateBps: 2500, qualifyingMonthLimit: 6 },
    });
    const next = await apply();
    await approve(next.id);
    await approve(next.id);
    const relationships = await db.parentGroupRelationship.findMany({
      where: { parentId, groupId },
      include: { enrollments: true },
    });
    expect(relationships).toHaveLength(1);
    expect(relationships[0]?.tariff).toBe("ONE_WEEK_LESSON_VALUE");
    expect(relationships[0]?.commissionRateBps).toBeNull();
    expect(relationships[0]?.qualifyingMonthLimit).toBeNull();
    expect(relationships[0]?.enrollments).toHaveLength(2);
    const another = await apply(second);
    await approve(another.id);
    expect(
      (
        await db.parentGroupRelationship.findUniqueOrThrow({
          where: {
            id: (
              await db.application.findUniqueOrThrow({
                where: { id: another.id },
              })
            ).relationshipId,
          },
        })
      ).tariff,
    ).toBe("ONE_WEEK_LESSON_VALUE");
    expect((await applicationDetail(parent, first.id)).contact).toBeNull();
  });
  it("два преподавательских одобрения не занимают одно последнее место", async () => {
    await db.group.update({
      where: { id: groupId },
      data: { capacity: 1, externallyOccupiedSeats: 0 },
    });
    const a = await apply(),
      b = await apply(second);
    const results = await Promise.allSettled([approve(a.id), approve(b.id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(await db.enrollment.count({ where: { status: "ACTIVE" } })).toBe(1);
    expect((await publicGroup("demo-lesson-2"))?.availableSeats).toBe(0);
  });
  it("одобрение и внешние места используют общую блокировку группы", async () => {
    await db.group.update({
      where: { id: groupId },
      data: { capacity: 1, externallyOccupiedSeats: 0 },
    });
    const { id } = await apply();
    const results = await Promise.allSettled([
      approve(id),
      teachingCommand(teacher, {
        action: "seats",
        id: groupId,
        version: 0,
        seats: 1,
      }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const group = await db.group.findUniqueOrThrow({ where: { id: groupId } });
    expect(
      group.externallyOccupiedSeats +
        (await db.enrollment.count({ where: { status: "ACTIVE" } })),
    ).toBe(1);
  });
  it("отменяет только ожидающую заявку и не допускает неверных переходов", async () => {
    const { id } = await apply();
    await applicationCommand(parent, {
      action: "cancel-pending",
      id,
      version: 0,
    });
    await expect(approve(id)).rejects.toMatchObject({ status: 409 });
    expect(await db.enrollment.count()).toBe(0);
    const next = await apply();
    await approve(next.id);
    await expect(
      applicationCommand(parent, {
        action: "cancel-pending",
        id: next.id,
        version: 1,
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      applicationCommand(teacher, {
        action: "confirm-cancellation",
        id: next.id,
        version: 1,
        reason: "OTHER",
      }),
    ).rejects.toMatchObject({ status: 409 });
    await applicationCommand(parent, {
      action: "request-cancellation",
      id: next.id,
      version: 1,
      reason: "OTHER",
    });
    await expect(
      applicationCommand(teacher, {
        action: "complete",
        id: next.id,
        version: 2,
        reason: "OTHER",
      }),
    ).rejects.toMatchObject({ status: 409 });
  });
  it("родитель видит снимок условий; смена редакции требует новой заявки", async () => {
    const { id } = await apply();
    const previous = await db.groupRevision.findUniqueOrThrow({
      where: { id: revisionId },
    });
    const next = await db.groupRevision.create({
      data: {
        ...previous,
        id: undefined,
        title: "Новые условия для другой редакции",
        monthlyPriceTiyn: 9999900n,
      },
    });
    await db.group.update({
      where: { id: groupId },
      data: { publishedRevisionId: next.id },
    });
    expect(
      (await applicationDetail(parent, id)).revision.monthlyPriceTiyn,
    ).toBe(previous.monthlyPriceTiyn);
    await expect(approve(id)).rejects.toMatchObject({ status: 409 });
    await expect(applicationCommand(second, payload())).rejects.toMatchObject({
      status: 409,
    });
    await applicationCommand(parent, {
      action: "cancel-pending",
      id,
      version: 0,
    });
    revisionId = next.id;
    expect((await apply()).id).not.toBe(id);
  });
  it("проверяет роли/владельцев и не принимает заявки в закрытые или демо группы", async () => {
    const { id } = await apply();
    for (const h of [second, outsider])
      await expect(applicationDetail(h, id)).rejects.toMatchObject({
        status: 404,
      });
    await expect(applicationDetail(admin, id)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      applicationCommand(parent, { action: "approve", id, version: 0 }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      applicationCommand(outsider, { action: "approve", id, version: 0 }),
    ).rejects.toMatchObject({ status: 404 });
    await db.group.update({
      where: { id: groupId },
      data: { status: "PAUSED" },
    });
    await expect(apply(second)).rejects.toMatchObject({ status: 404 });
    await expect(approve(id)).rejects.toMatchObject({ status: 409 });
    await db.group.update({
      where: { id: groupId },
      data: { status: "PUBLISHED", isDemo: true },
    });
    await expect(apply(second)).rejects.toMatchObject({ status: 404 });
    await expect(
      applicationFormData(parent, "demo-lesson-2"),
    ).rejects.toMatchObject({ status: 404 });
  });
  it("отказ не раскрывает контакты, блокировка прекращает их выдачу", async () => {
    const first = await apply();
    await applicationCommand(teacher, {
      action: "reject",
      id: first.id,
      version: 0,
      reason: "LEVEL_MISMATCH",
    });
    expect((await applicationDetail(parent, first.id)).contact).toBeNull();
    const next = await apply();
    await approve(next.id);
    await db.user.update({
      where: { id: teacherId },
      data: { suspended: true },
    });
    expect((await applicationDetail(parent, next.id)).contact).toBeNull();
    const publicData = JSON.stringify(
      await publicGroup("demo-lesson-2"),
      (_, v) => (typeof v === "bigint" ? String(v) : v),
    );
    expect(publicData).not.toContain("example.test");
  });
  it("HTTP проверяет Origin, размер, роль, согласие и rate limit", async () => {
    const req = (
      body: unknown,
      cookie = parent.get("cookie")!,
      from = origin,
    ) =>
      new Request(origin + "/api/applications", {
        method: "POST",
        headers: {
          Origin: from,
          "Content-Type": "application/json",
          Cookie: cookie,
        },
        body: JSON.stringify(body),
      });
    expect((await handleApplications(req(payload(), ""))).status).toBe(401);
    expect(
      (
        await handleApplications(
          req(payload(), parent.get("cookie")!, "https://other.invalid"),
        )
      ).status,
    ).toBe(403);
    expect((await handleApplications(req("x".repeat(5000)))).status).toBe(413);
    expect(
      (await handleApplications(req({ ...payload(), contactConsent: false })))
        .status,
    ).toBe(400);
    const good = await handleApplications(req(payload()));
    expect(good.status).toBe(200);
    expect(good.headers.get("cache-control")).toBe("no-store");
    for (let i = 0; i < 60; i++)
      await limit("applications-write", parentId, 1000, 900);
    expect((await handleApplications(req(payload()))).status).toBe(429);
  });
});

it("MAIL-STATE: повтор заявки и её одобрения не дублирует зашифрованное уведомление", async () => {
  const snapshot = await db.outboxMessage.findMany({ select: { id: true } });
  const request = payload();
  const { id } = await applicationCommand(parent, request);
  await applicationCommand(parent, request);
  await approve(id);
  await approve(id);
  const notices = await db.outboxMessage.findMany({
    where: { id: { notIn: snapshot.map((r) => r.id) } },
    select: { subjectId: true, encryptedPayload: true },
  });
  expect(notices.map((r) => r.subjectId).sort()).toEqual(
    [teacherId, parentId].sort(),
  );
  for (const notice of notices)
    expect(notice.encryptedPayload).not.toMatch(
      /@|Новая заявка|Заявка одобрена/,
    );
});
it("LETTER-03 письмо о заявке называет группу и открывает саму заявку", async () => {
  await db.outboxMessage.deleteMany({
    where: { subjectId: { in: [teacherId, parentId] } },
  });
  const { id } = await apply();
  await approve(id);
  for (const [subjectId, subject, path] of [
    [teacherId, "synyp.kz · Новая заявка", `/teacher/applications/${id}`],
    [parentId, "synyp.kz · Заявка одобрена", `/parent/applications/${id}`],
  ] as const) {
    const row = await db.outboxMessage.findFirstOrThrow({
      where: { subjectId },
    });
    const [iv, tag, data] = row.encryptedPayload
      .split(".")
      .map((part) => Buffer.from(part, "base64"));
    const cipher = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(process.env.MAIL_ENCRYPTION_KEY!, "hex"),
      iv!,
    );
    cipher.setAuthTag(tag!);
    const mail = JSON.parse(
      Buffer.concat([cipher.update(data!), cipher.final()]).toString("utf8"),
    ) as { subject: string; text: string };
    const { title } = await db.groupRevision.findUniqueOrThrow({
      where: { id: revisionId },
    });
    expect(mail.subject).toBe(subject);
    expect(mail.text).toContain(`«${title}»`);
    expect(mail.text).toContain(path);
  }
});
it("не принимает заявку без контактного телефона родителя", async () => {
  await db.user.update({ where: { id: parentId }, data: { phone: null } });
  await expect(
    applicationCommand(parent, {
      action: "apply",
      groupId,
      revisionId,
      requestId: randomUUID(),
      educationLevelId: "",
      contactConsent: true,
    }),
  ).rejects.toMatchObject({ status: 400 });
});
it("план первого занятия принадлежит преподавателю и не создаёт финансовых событий", async () => {
  const { id } = await apply();
  await approve(id);
  const command = {
    action: "plan-first-lesson",
    id,
    version: 1,
    date: "2027-03-02",
  };
  await expect(applicationCommand(parent, command)).rejects.toMatchObject({
    status: 403,
  });
  await expect(applicationCommand(outsider, command)).rejects.toMatchObject({
    status: 404,
  });
  await applicationCommand(teacher, command);
  const detail = await applicationDetail(parent, id);
  expect(
    detail.enrollment?.plannedFirstLessonDate?.toISOString().slice(0, 10),
  ).toBe(command.date);
  expect(await db.tuitionEvent.count()).toBe(0);
  expect(await db.commissionLesson.count()).toBe(0);
  expect(
    (await db.parentGroupRelationship.findFirstOrThrow()).weekStart,
  ).toBeNull();
  await expect(applicationCommand(teacher, command)).rejects.toMatchObject({
    status: 409,
  });
});

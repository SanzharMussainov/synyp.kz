import { enrollTestAdmin } from "./mfa-helper";
import { beforeAll, beforeEach, afterAll, it, expect } from "vitest";
import { createDecipheriv, randomUUID } from "node:crypto";
import { db } from "./fixture-db";
import { hashPassword } from "@/modules/auth/password";
import { handleAuth } from "@/modules/auth/http";
import { adminCommand, adminData } from "@/modules/admin/service";
import { handleAdmin } from "@/modules/admin/http";
import { teachingCommand } from "@/modules/teaching/service";
import { publicGroup } from "@/modules/catalog/service";
import { queueReviewNotices } from "@/modules/admin/review-notices";
import { createCatalogFixture } from "../scripts/catalog-fixture";
import { seedTaxonomies } from "@/modules/admin/taxonomy-seed";
if (
  process.env.RUN_DB_TESTS !== "1" ||
  new URL(process.env.DATABASE_URL!).pathname !== "/synyp_test" ||
  new URL(process.env.DATABASE_URL!).port !== "5434"
)
  throw new Error("Только тестовая БД.");
const origin = "http://127.0.0.1:3000",
  password = "Synthetic-admin-tests-2026";
let hashed = "",
  admin = new Headers(),
  teacher = new Headers(),
  parent = new Headers(),
  teacherId = "",
  parentId = "";
beforeAll(async () => {
  hashed = await hashPassword(password);
});
beforeEach(async () => {
  await db.$executeRawUnsafe(
    'TRUNCATE "User","Category","City","EducationLevel","ExamType","RateLimitBucket","AuditEvent" CASCADE',
  );
  process.env.CATALOG_DEMO_MODE = "false";
  for (const role of ["ADMIN", "TEACHER", "PARENT"] as const) {
    const email = `admin-test-${role.toLowerCase()}@example.test`;
    const id = randomUUID();
    const u = await db.user.create({
      data: {
        id,
        name: "Synthetic",
        phone: "+77000000000",
        email,
        emailVerified: true,
        role,
        ...(role === "TEACHER"
          ? { teacherProfile: { create: { displayName: "Synthetic" } } }
          : {}),
        accounts: {
          create: {
            providerId: "credential",
            accountId: id,
            password: hashed,
          },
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
      admin = h;
      await enrollTestAdmin(h);
    } else if (role === "TEACHER") {
      teacher = h;
      teacherId = u.id;
    } else {
      parent = h;
      parentId = u.id;
    }
  }
  // Справочники для каждого теста — напрямую, с запасом по времени: команда панели
  // ограничивает транзакцию 15 с, и под нагрузкой ЦП подготовка падала по таймауту
  // (docs/STATUS.md). Саму команду проверяют отдельные тесты ниже.
  await db.$transaction(seedTaxonomies, { timeout: 60000 });
});
afterAll(async () => db.$disconnect());
async function createGroup(title = "Синтетическая группа", capacity = 3) {
  const subject = await db.subject.findUniqueOrThrow({
    where: { slug: "mathematics" },
  });
  const data = {
    title,
    description:
      "Синтетическое подробное описание учебной программы без контактной информации.",
    subjectId: subject.id,
    levelId: "",
    examId: "",
    format: "ONLINE",
    cityId: "",
    venue: "",
    teachingLanguage: "Русский",
    timezone: "Asia/Almaty",
    startDate: "2027-02-01",
    monthlyPrice: "15000",
    capacity,
    schedule: [{ weekday: 1, startMinute: 1080, endMinute: 1140 }],
  };
  const { id } = await teachingCommand(teacher, { action: "create", data });
  await teachingCommand(teacher, { action: "submit", id, version: 0 });
  return { id, data };
}
async function reviewGroup(id: string, decision = "approve") {
  const g = await db.group.findUniqueOrThrow({
    where: { id },
    include: { revisions: { where: { status: "PENDING_REVIEW" } } },
  });
  return {
    action: "review",
    kind: "group",
    id,
    version: g.version,
    revisionId: g.revisions[0]!.id,
    decision,
    reason: decision === "approve" ? "APPROVED_CONTENT" : "INCOMPLETE",
    checked: true,
  };
}
async function profile() {
  await teachingCommand(teacher, {
    action: "profile-save",
    version: 0,
    data: {
      displayName: "Синтетический преподаватель",
      biography:
        "Синтетическая биография преподавателя с подробным описанием опыта обучения.",
    },
  });
  await teachingCommand(teacher, { action: "profile-submit", version: 1 });
  const r = await db.teacherProfileRevision.findFirstOrThrow({
    where: { profileId: teacherId, status: "PENDING_REVIEW" },
  });
  await adminCommand(admin, {
    action: "review",
    kind: "profile",
    id: teacherId,
    version: 2,
    revisionId: r.id,
    decision: "approve",
    reason: "APPROVED_CONTENT",
    checked: true,
  });
}
it("не допускает анонимные/родительские/учительские административные команды и чтение", async () => {
  for (const [h, status] of [
    [new Headers(), 401],
    [parent, 403],
    [teacher, 403],
  ] as const) {
    await expect(adminData(h, "users")).rejects.toMatchObject({ status });
    for (const action of [
      "seed-taxonomies",
      "review",
      "user-status",
      "deletion",
      "taxonomy-save",
      "taxonomy-delete",
    ]) {
      const r = await handleAdmin(
        new Request(origin + "/api/admin", {
          method: "POST",
          headers: {
            ...Object.fromEntries(h),
            Origin: origin,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ action }),
        }),
      );
      expect(r.status).toBe(status);
    }
  }
});
it("публикует только после проверки группы и профиля, исключает повтор и устаревшую версию", async () => {
  const { id } = await createGroup();
  const cmd = await reviewGroup(id);
  await adminCommand(admin, cmd);
  const g = await db.group.findUniqueOrThrow({ where: { id } });
  expect(await publicGroup(g.slug!)).toBeNull();
  await profile();
  expect(await publicGroup(g.slug!)).not.toBeNull();
  // Одобренное публичное имя становится именем профиля и аккаунта.
  const approved = await db.user.findUniqueOrThrow({
    where: { id: teacherId },
    include: { teacherProfile: true },
  });
  expect(approved.name).toBe("Синтетический преподаватель");
  expect(approved.teacherProfile?.displayName).toBe(
    "Синтетический преподаватель",
  );
  await expect(adminCommand(admin, cmd)).rejects.toMatchObject({ status: 409 });
  expect(
    await db.auditEvent.count({
      where: { action: { startsWith: "admin.review" } },
    }),
  ).toBe(2);
});
it("отклоняет новую редакцию без замены публичной и одобряет последующую", async () => {
  const { id, data } = await createGroup();
  await profile();
  await adminCommand(admin, await reviewGroup(id));
  const old = await db.group.findUniqueOrThrow({ where: { id } });
  await teachingCommand(teacher, {
    action: "save",
    id,
    version: old.version,
    data: { ...data, title: "Изменённая синтетическая программа" },
  });
  await teachingCommand(teacher, {
    action: "submit",
    id,
    version: old.version + 1,
  });
  await adminCommand(admin, await reviewGroup(id, "reject"));
  expect(
    (await db.group.findUniqueOrThrow({ where: { id } })).publishedRevisionId,
  ).toBe(old.publishedRevisionId);
  const v = (await db.group.findUniqueOrThrow({ where: { id } })).version;
  await teachingCommand(teacher, {
    action: "save",
    id,
    version: v,
    data: { ...data, title: "Новая синтетическая программа" },
  });
  await teachingCommand(teacher, { action: "submit", id, version: v + 1 });
  await adminCommand(admin, await reviewGroup(id));
  expect((await publicGroup(old.slug!))?.title).toBe(
    "Новая синтетическая программа",
  );
});
it("повторно обнаруживает контакты и не позволяет одобрить контактную редакцию", async () => {
  const { id } = await createGroup("Напишите qa@example.test");
  await expect(
    adminCommand(admin, await reviewGroup(id)),
  ).rejects.toMatchObject({ status: 409 });
  await adminCommand(admin, await reviewGroup(id, "reject"));
  expect((await db.group.findUniqueOrThrow({ where: { id } })).status).toBe(
    "REJECTED",
  );
  expect(JSON.stringify(await db.auditEvent.findMany())).not.toContain(
    "qa@example.test",
  );
});
it("повторно проверяет вместимость при одобрении и сохраняет паузу", async () => {
  const { id, data } = await createGroup();
  await profile();
  await adminCommand(admin, await reviewGroup(id));
  let g = await db.group.findUniqueOrThrow({ where: { id } });
  await teachingCommand(teacher, {
    action: "save",
    id,
    version: g.version,
    data: { ...data, capacity: 1 },
  });
  await teachingCommand(teacher, {
    action: "submit",
    id,
    version: g.version + 1,
  });
  // Isolated fixture: occupancy can change after submission; approval must check it again.
  await db.group.update({
    where: { id },
    data: { externallyOccupiedSeats: 2 },
  });
  await expect(
    adminCommand(admin, await reviewGroup(id)),
  ).rejects.toMatchObject({ status: 409 });
  await db.group.update({
    where: { id },
    data: { externallyOccupiedSeats: 0 },
  });
  g = await db.group.findUniqueOrThrow({ where: { id } });
  await teachingCommand(teacher, { action: "pause", id, version: g.version });
  await adminCommand(admin, await reviewGroup(id));
  expect((await db.group.findUniqueOrThrow({ where: { id } })).status).toBe(
    "PAUSED",
  );
});
it("идемпотентно заполняет справочники, сохраняет пользовательские названия, запрещает удаление связанного", async () => {
  const count = await db.educationLevel.count();
  await adminCommand(admin, { action: "seed-taxonomies", confirm: true });
  expect(await db.educationLevel.count()).toBe(count);
  const category = await db.category.findUniqueOrThrow({
    where: { slug: "school" },
  });
  await adminCommand(admin, {
    action: "taxonomy-save",
    kind: "Category",
    id: category.id,
    expectedName: category.name,
    name: "Учебные предметы",
    slug: "ignored-slug",
    description: "",
    categoryId: "",
  });
  await adminCommand(admin, { action: "seed-taxonomies", confirm: true });
  expect(
    (await db.category.findUniqueOrThrow({ where: { id: category.id } })).name,
  ).toBe("Учебные предметы");
  await expect(
    adminCommand(admin, {
      action: "taxonomy-delete",
      kind: "Category",
      id: category.id,
      expectedName: "Учебные предметы",
    }),
  ).rejects.toMatchObject({ status: 409 });
  const created = await adminCommand(admin, {
    action: "taxonomy-save",
    kind: "ExamType",
    id: "",
    expectedName: "",
    name: "Синтетический экзамен",
    slug: "synthetic-exam",
    description: "",
    categoryId: "",
  });
  await adminCommand(admin, {
    action: "taxonomy-delete",
    kind: "ExamType",
    id: created.id,
    expectedName: "Синтетический экзамен",
  });
  expect(
    await db.examType.findUnique({ where: { id: created.id } }),
  ).toBeNull();
});
it("блокирует пользователя, отзывает сессии и скрывает публикации; ADMIN защищён", async () => {
  const { id } = await createGroup();
  await profile();
  await adminCommand(admin, await reviewGroup(id));
  const u = await db.user.findUniqueOrThrow({ where: { id: teacherId } });
  await adminCommand(admin, {
    action: "user-status",
    id: u.id,
    expectedUpdatedAt: u.updatedAt.toISOString(),
    suspended: true,
    reason: "POLICY_VIOLATION",
  });
  expect(await db.session.count({ where: { userId: u.id } })).toBe(0);
  expect(
    await publicGroup(
      (await db.group.findUniqueOrThrow({ where: { id } })).slug!,
    ),
  ).toBeNull();
  const a = await db.user.findFirstOrThrow({ where: { role: "ADMIN" } });
  await expect(
    adminCommand(admin, {
      action: "user-status",
      id: a.id,
      expectedUpdatedAt: a.updatedAt.toISOString(),
      suspended: true,
      reason: "POLICY_VIOLATION",
    }),
  ).rejects.toMatchObject({ status: 403 });
  const suspended = await db.user.findUniqueOrThrow({
    where: { id: teacherId },
  });
  await adminCommand(admin, {
    action: "user-status",
    id: teacherId,
    expectedUpdatedAt: suspended.updatedAt.toISOString(),
    suspended: false,
    reason: "RESTORED",
  });
  expect(await db.session.count({ where: { userId: teacherId } })).toBe(0);
  expect(
    await publicGroup(
      (await db.group.findUniqueOrThrow({ where: { id } })).slug!,
    ),
  ).not.toBeNull();
});
it("не перезаписывает описание справочника устаревшей формой", async () => {
  const city = await db.city.findUniqueOrThrow({ where: { slug: "almaty" } });
  const body = {
    action: "taxonomy-save",
    kind: "City",
    id: city.id,
    name: city.name,
    slug: city.slug,
    description:
      "Обновлённое описание города для проверки конкурирующих изменений справочника.",
    categoryId: "",
    expectedName: city.name,
    expectedDescription: city.description,
    expectedCategoryId: "",
  };
  await adminCommand(admin, body);
  await expect(
    adminCommand(admin, { ...body, description: city.description }),
  ).rejects.toMatchObject({ status: 409 });
  expect(
    (await db.city.findUniqueOrThrow({ where: { id: city.id } })).description,
  ).toBe(body.description);
});
it("обрабатывает запрос удаления без неподтверждённого уничтожения и пишет аудит", async () => {
  const r = await db.accountDeletionRequest.create({
    data: { userId: parentId },
  });
  await adminCommand(admin, {
    action: "deletion",
    id: r.id,
    expectedUpdatedAt: r.updatedAt.toISOString(),
    status: "PROCESSING",
    reason: "RETENTION_PENDING",
  });
  expect(await db.user.findUnique({ where: { id: parentId } })).not.toBeNull();
  await expect(
    adminCommand(admin, {
      action: "deletion",
      id: r.id,
      expectedUpdatedAt: r.updatedAt.toISOString(),
      status: "COMPLETED",
      reason: "REQUEST_REVIEW",
    }),
  ).rejects.toBeDefined();
  expect(
    await db.auditEvent.count({
      where: { targetId: r.id, action: { contains: "RETENTION_PENDING" } },
    }),
  ).toBe(1);
});
it("проверяет Origin, тело, явную проверку и не раскрывает данные в ошибках", async () => {
  const h = {
    ...Object.fromEntries(admin),
    "Content-Type": "application/json",
  };
  expect(
    (
      await handleAdmin(
        new Request(origin + "/api/admin", {
          method: "POST",
          headers: { ...h, Origin: "http://evil.test" },
          body: "{}",
        }),
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await handleAdmin(
        new Request(origin + "/api/admin", {
          method: "POST",
          headers: { ...h, Origin: origin },
          body: "x".repeat(17000),
        }),
      )
    ).status,
  ).toBe(413);
  const { id } = await createGroup();
  await expect(
    adminCommand(admin, { ...(await reviewGroup(id)), checked: false }),
  ).rejects.toBeDefined();
});
it("поиск пользователей фильтруется сервером без учёта регистра и сохраняет границу MFA", async () => {
  const email = (await db.user.findUniqueOrThrow({ where: { id: parentId } }))
    .email;
  const found = await adminData(admin, "users", 1, email.toUpperCase());
  expect(found.kind).toBe("users");
  expect(found.items).toHaveLength(1);
  const empty = await adminData(
    admin,
    "users",
    1,
    "missing-synthetic@example.test",
  );
  expect(empty.items).toHaveLength(0);
  await expect(adminData(parent, "users", 1, email)).rejects.toMatchObject({
    status: 403,
  });
});
it("каталог покрывает обязательные направления и остаётся без дублей", async () => {
  const math = await db.subject.findUniqueOrThrow({
    where: { slug: "mathematics" },
  });
  await db.subject.update({
    where: { id: math.id },
    data: { name: "Математика — уточнённое название" },
  });
  expect(await db.subject.count()).toBeGreaterThanOrEqual(90);
  expect(await db.educationLevel.count()).toBeGreaterThanOrEqual(17);
  expect(await db.examType.count()).toBeGreaterThanOrEqual(15);
  const before = await db.subject.count();
  await adminCommand(admin, { action: "seed-taxonomies", confirm: true });
  expect(await db.subject.count()).toBe(before);
  expect(
    (await db.subject.findUniqueOrThrow({ where: { id: math.id } })).name,
  ).toBe("Математика — уточнённое название");
});
it("демо-генератор сохраняет расширенный справочник без дублей", async () => {
  const before = await db.subject.count();
  const levels = await db.educationLevel.count();
  const exams = await db.examType.count();
  await createCatalogFixture();
  await createCatalogFixture();
  await adminCommand(admin, { action: "seed-taxonomies", confirm: true });
  expect(await db.subject.count()).toBe(before);
  expect(await db.educationLevel.count()).toBe(levels);
  expect(await db.examType.count()).toBe(exams);
});

it("moderates level suggestions only through ADMIN with MFA", async () => {
  const suggestion = await teachingCommand(teacher, {
    action: "suggest-level",
    name: "Синтетический уровень C2",
  });
  await expect(
    adminCommand(teacher, {
      action: "level-suggestion",
      id: suggestion.id,
      decision: "approve",
    }),
  ).rejects.toMatchObject({ status: 403 });
  await adminCommand(admin, {
    action: "level-suggestion",
    id: suggestion.id,
    decision: "approve",
  });
  expect(
    await db.educationLevel.count({
      where: { name: "Синтетический уровень C2" },
    }),
  ).toBe(1);
  await expect(
    adminCommand(admin, {
      action: "level-suggestion",
      id: suggestion.id,
      decision: "approve",
    }),
  ).rejects.toMatchObject({ status: 409 });
  const rejected = await teachingCommand(teacher, {
    action: "suggest-level",
    name: "Отклонённый уровень",
  });
  await adminCommand(admin, {
    action: "level-suggestion",
    id: rejected.id,
    decision: "reject",
  });
  expect(
    await db.educationLevel.count({ where: { name: "Отклонённый уровень" } }),
  ).toBe(0);
});

/** Письма в очереди адресату, от старых к новым. */
async function letters(subjectId: string) {
  const rows = await db.outboxMessage.findMany({
    where: { subjectId },
    orderBy: { createdAt: "asc" },
  });
  return rows.map(({ encryptedPayload }) => {
    const [iv, tag, data] = encryptedPayload
      .split(".")
      .map((part) => Buffer.from(part, "base64"));
    const cipher = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(process.env.MAIL_ENCRYPTION_KEY!, "hex"),
      iv!,
    );
    cipher.setAuthTag(tag!);
    return JSON.parse(
      Buffer.concat([cipher.update(data!), cipher.final()]).toString("utf8"),
    ) as { to: string; subject: string; text: string };
  });
}
it("LETTER-01 преподаватель получает письмо о каждом решении модератора", async () => {
  const { id, data } = await createGroup();
  await adminCommand(admin, await reviewGroup(id, "reject"));
  await teachingCommand(teacher, { action: "save", id, version: 2, data });
  await teachingCommand(teacher, { action: "submit", id, version: 3 });
  const approve = await reviewGroup(id);
  await adminCommand(admin, approve); // профиль ещё не одобрен
  await expect(adminCommand(admin, approve)).rejects.toMatchObject({
    status: 409,
  });
  await profile();
  await teachingCommand(teacher, { action: "save", id, version: 5, data });
  await teachingCommand(teacher, { action: "submit", id, version: 6 });
  await adminCommand(admin, await reviewGroup(id));
  const mail = await letters(teacherId);
  expect(mail.map((m) => m.subject)).toEqual([
    "synyp.kz · Группе нужны исправления",
    "synyp.kz · Группа прошла проверку",
    "synyp.kz · Профиль одобрен",
    "synyp.kz · Группа опубликована",
  ]);
  expect(mail[0]!.text).toContain("дополните описание");
  expect(mail[0]!.text).toContain(`/teacher/groups/${id}`);
  expect(mail[1]!.text).toContain("в каталоге её пока не видно");
  expect(mail[2]!.text).toContain("видны в каталоге");
  const g = await db.group.findUniqueOrThrow({ where: { id } });
  expect(mail[3]!.text).toContain(`/groups/${g.slug}`);
  expect(mail[3]!.text).toContain("Синтетическая группа");
});
it("LETTER-02 администратору: сразу, затем не чаще раза в час, раз в сутки и не ночью", async () => {
  const adminId = (await db.user.findFirstOrThrow({ where: { role: "ADMIN" } }))
    .id;
  const count = () => db.outboxMessage.count({ where: { subjectId: adminId } });
  const base = new Date("2027-01-15T07:00:00Z"); // полдень в Алматы
  const at = (hours: number) => new Date(base.getTime() + hours * 3600 * 1000);
  const submittedAt = (when: Date) =>
    db.auditEvent.updateMany({
      where: { action: "teaching.submit" },
      data: { createdAt: when },
    });
  expect(await queueReviewNotices(base)).toBe(0); // проверять нечего
  const { id, data } = await createGroup();
  await submittedAt(at(-0.1));
  expect(await queueReviewNotices(new Date("2027-01-14T19:00:00Z"))).toBe(0); // ночь
  const runs = await Promise.all([
    queueReviewNotices(base),
    queueReviewNotices(base),
  ]);
  expect(runs.sort()).toEqual([0, 1]);
  const [mail] = await letters(adminId);
  expect(mail!.subject).toBe("synyp.kz · Ждут проверки");
  expect(mail!.text).toContain("Групп: 1");
  expect(mail!.text).not.toContain("Профилей");
  // Повторная отправка: в течение часа письма нет, потом одно.
  await teachingCommand(teacher, { action: "save", id, version: 1, data });
  await teachingCommand(teacher, { action: "submit", id, version: 2 });
  await submittedAt(at(0.2));
  expect(await queueReviewNotices(at(0.5))).toBe(0);
  expect(await queueReviewNotices(at(1.1))).toBe(1);
  // Новых отправок нет: следующее письмо только через сутки.
  expect(await queueReviewNotices(at(5))).toBe(0);
  expect(await queueReviewNotices(at(25.2))).toBe(1);
  expect(await count()).toBe(3);
  await adminCommand(admin, await reviewGroup(id));
  expect(await queueReviewNotices(at(50))).toBe(0);
});

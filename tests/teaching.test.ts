import { beforeAll, beforeEach, afterAll, it, expect, describe } from "vitest";
import { db } from "./fixture-db";
import { createCatalogFixture } from "../scripts/catalog-fixture";
import { hashPassword } from "@/modules/auth/password";
import { handleAuth } from "@/modules/auth/http";
import { teachingCommand, teachingData } from "@/modules/teaching/service";
import { handleTeaching } from "@/modules/teaching/http";
import { publicGroup, publicTeacher } from "@/modules/catalog/service";
import { groupSchema } from "@/modules/teaching/validation";
import { contactFlags } from "@/modules/teaching/contacts";
if (
  process.env.RUN_DB_TESTS !== "1" ||
  !process.env.DATABASE_URL?.endsWith("/synyp_test")
)
  throw new Error("Только изолированная тестовая БД.");
const origin = "http://127.0.0.1:3000",
  password = "Synthetic-teaching-tests-2026";
let hashed = "",
  teacherId = "",
  teacher = new Headers(),
  other = new Headers(),
  parent = new Headers(),
  admin = new Headers();
let input: {
  title: string;
  description: string;
  subjectId: string;
  levelId: string;
  examId: string;
  format: "ONLINE";
  cityId: string;
  venue: string;
  teachingLanguage: "Русский";
  timezone: "Asia/Almaty";
  startDate: string;
  monthlyPrice: string;
  capacity: number;
  schedule: { weekday: number; startMinute: number; endMinute: number }[];
};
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
  const res = await handleAuth(
    new Request(origin + "/api/auth/login", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    }),
    "login",
  );
  expect(res.status).toBe(200);
  return new Headers({
    Cookie: res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; "),
  });
}
beforeEach(async () => {
  await db.$executeRawUnsafe(
    'TRUNCATE "User", "Category", "City", "EducationLevel", "ExamType", "RateLimitBucket", "AuditEvent" CASCADE',
  );
  process.env.CATALOG_DEMO_MODE = "true";
  teacherId = (await createCatalogFixture()).teacherId;
  teacher = await login(teacherId, "catalog-fixture@example.test");
  for (const role of ["TEACHER", "PARENT", "ADMIN"] as const) {
    const email = `synthetic-${role.toLowerCase()}@example.test`;
    const user = await db.user.create({
      data: {
        name: "Synthetic",
        phone: "+77000000000",
        email,
        emailVerified: true,
        role,
        ...(role === "TEACHER"
          ? { teacherProfile: { create: { displayName: "Synthetic" } } }
          : {}),
      },
    });
    const h = await login(user.id, email);
    if (role === "TEACHER") other = h;
    else if (role === "PARENT") parent = h;
    else admin = h;
  }
  input = {
    title: "Синтетическая алгебра",
    description:
      "Синтетическое описание учебной программы для тестирования редакций и расписания.",
    subjectId: (
      await db.subject.findUniqueOrThrow({ where: { slug: "demo-math" } })
    ).id,
    levelId: "",
    examId: "",
    format: "ONLINE",
    cityId: "",
    venue: "",
    teachingLanguage: "Русский",
    timezone: "Asia/Almaty",
    startDate: "2027-01-15",
    monthlyPrice: "12345.67",
    capacity: 8,
    schedule: [{ weekday: 1, startMinute: 1080, endMinute: 1140 }],
  };
});
afterAll(async () => {
  delete process.env.CATALOG_DEMO_MODE;
  await db.$disconnect();
});
const command = (data: unknown) => teachingCommand(teacher, data);
describe("Кабинет преподавателя — настоящий PostgreSQL", () => {
  it("создаёт черновик и отправляет в очередь без публикации", async () => {
    const { id } = await command({ action: "create", data: input });
    const group = await db.group.findUniqueOrThrow({
      where: { id },
      include: { revisions: true },
    });
    expect(group.status).toBe("DRAFT");
    expect(group.revisions[0]!.monthlyPriceTiyn).toBe(1234567n);
    expect(await publicGroup(group.slug!)).toBeNull();
    await command({ action: "submit", id, version: 0 });
    expect((await db.group.findUniqueOrThrow({ where: { id } })).status).toBe(
      "PENDING_REVIEW",
    );
    expect(await publicGroup(group.slug!)).toBeNull();
  });
  it("сохраняет публичный снимок при изменении цены, расписания и вместимости", async () => {
    const group = await db.group.findUniqueOrThrow({
      where: { slug: "demo-lesson-2" },
    });
    const old = await publicGroup(group.slug!);
    await command({
      action: "save",
      id: group.id,
      version: 0,
      data: { ...input, capacity: 5, title: "Новая закрытая редакция" },
    });
    await command({ action: "submit", id: group.id, version: 1 });
    const actual = await publicGroup(group.slug!);
    expect(actual?.title).toBe(old?.title);
    expect(actual?.monthlyPriceTiyn).toBe(old?.monthlyPriceTiyn);
    expect(actual?.schedule).toEqual(old?.schedule);
    expect(actual?.capacity).toBe(8);
    expect(
      (await db.group.findUniqueOrThrow({ where: { id: group.id } }))
        .publishedRevisionId,
    ).toBe(group.publishedRevisionId);
  });
  it("заменяет ожидающую редакцию, сохраняет историю и пометки контактов", async () => {
    const { id } = await command({
      action: "create",
      data: {
        ...input,
        description:
          input.description +
          " email: private@example.test, WhatsApp +7 (700) 123-45-67",
      },
    });
    await command({ action: "submit", id, version: 0 });
    await command({ action: "save", id, version: 1, data: input });
    const rows = await db.groupRevision.findMany({ where: { groupId: id } });
    expect(rows.filter((r) => r.status === "DRAFT")).toHaveLength(1);
    expect(rows.find((r) => r.status === "SUPERSEDED")?.contactFlags).toEqual(
      expect.arrayContaining(["EMAIL", "PHONE", "MESSENGER"]),
    );
    expect(JSON.stringify(await db.auditEvent.findMany())).not.toContain(
      "private@example.test",
    );
  });
  it("запрещает чужие группы, неподходящие роли и анонимный доступ", async () => {
    const group = await db.group.findFirstOrThrow();
    await expect(
      teachingCommand(other, { action: "archive", id: group.id, version: 0 }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(teachingData(other, group.id)).rejects.toMatchObject({
      status: 404,
    });
    for (const h of [parent, admin])
      await expect(
        teachingCommand(h, { action: "create", data: input }),
      ).rejects.toMatchObject({ status: 403 });
    await expect(
      teachingCommand(new Headers(), { action: "create", data: input }),
    ).rejects.toMatchObject({ status: 401 });
    await db.user.update({
      where: { id: teacherId },
      data: { suspended: true },
    });
    await expect(
      command({ action: "create", data: input }),
    ).rejects.toMatchObject({ status: 401 });
  });
  it("не позволяет выбрать владельца/статус/одобрение через payload", async () => {
    for (const extra of [
      { teacherId: "someone" },
      { status: "PUBLISHED" },
      { approvedAt: new Date().toISOString() },
      { isDemo: false },
    ])
      await expect(
        command({ action: "create", data: { ...input, ...extra } }),
      ).rejects.toThrow();
    expect(
      groupSchema.safeParse({
        ...input,
        schedule: [
          { weekday: 1, startMinute: 1000, endMinute: 1100 },
          { weekday: 1, startMinute: 1050, endMinute: 1150 },
        ],
      }).success,
    ).toBe(false);
    expect(
      groupSchema.safeParse({ ...input, startDate: "2027-02-31" }).success,
    ).toBe(false);
    expect(
      groupSchema.safeParse({ ...input, monthlyPrice: "NaN" }).success,
    ).toBe(false);
    await expect(
      command({
        action: "create",
        data: { ...input, subjectId: "00000000-0000-4000-8000-000000000000" },
      }),
    ).rejects.toMatchObject({ status: 400 });
  });
  it("защищает от CSRF, превышения тела, неверного JSON и анонимного POST", async () => {
    const req = (
      body: string,
      originHeader = origin,
      cookie = teacher.get("cookie")!,
    ) =>
      new Request(origin + "/api/teaching", {
        method: "POST",
        headers: {
          Origin: originHeader,
          "Content-Type": "application/json",
          Cookie: cookie,
        },
        body,
      });
    expect(
      (await handleTeaching(req("{}", "https://other.invalid"))).status,
    ).toBe(403);
    expect((await handleTeaching(req("{}", origin, ""))).status).toBe(401);
    expect((await handleTeaching(req("x"))).status).toBe(400);
    expect((await handleTeaching(req("x".repeat(50000)))).status).toBe(413);
    const res = await handleTeaching(
      req(JSON.stringify({ action: "create", data: input })),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
  it("пауза/возобновление используют только одобренную версию; архив сохраняет историю", async () => {
    const group = await db.group.findUniqueOrThrow({
      where: { slug: "demo-lesson-2" },
    });
    await command({ action: "pause", id: group.id, version: 0 });
    expect(await publicGroup(group.slug!)).toBeNull();
    await command({ action: "resume", id: group.id, version: 1 });
    expect(await publicGroup(group.slug!)).not.toBeNull();
    await command({ action: "archive", id: group.id, version: 2 });
    expect(await publicGroup(group.slug!)).toBeNull();
    expect(await db.groupRevision.count({ where: { groupId: group.id } })).toBe(
      1,
    );
    await expect(
      command({ action: "resume", id: group.id, version: 3 }),
    ).rejects.toMatchObject({ status: 409 });
    const { id } = await command({ action: "create", data: input });
    await expect(
      command({ action: "resume", id, version: 0 }),
    ).rejects.toMatchObject({ status: 409 });
  });
  it("не допускает переполнения с учётом платформенных зачислений и устаревших форм", async () => {
    const group = await db.group.findUniqueOrThrow({
      where: { slug: "demo-lesson-2" },
    });
    const p = await db.user.findFirstOrThrow({ where: { role: "PARENT" } });
    await db.parentGroupRelationship.create({
      data: {
        parentId: p.id,
        groupId: group.id,
        enrollments: { create: { status: "ACTIVE" } },
      },
    });
    await expect(
      command({ action: "seats", id: group.id, version: 0, seats: 8 }),
    ).rejects.toMatchObject({ status: 409 });
    const results = await Promise.allSettled([
      command({ action: "seats", id: group.id, version: 0, seats: 7 }),
      command({
        action: "save",
        id: group.id,
        version: 0,
        data: { ...input, capacity: 2 },
      }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    const current = await db.group.findUniqueOrThrow({
      where: { id: group.id },
    });
    expect(current.version).toBe(1);
    expect(current.externallyOccupiedSeats + 1).toBeLessThanOrEqual(
      current.capacity,
    );
    await expect(
      command({ action: "save", id: group.id, version: 0, data: input }),
    ).rejects.toMatchObject({ status: 409 });
  });
  it("публичный профиль меняется отдельной редакцией, контакты не раскрываются", async () => {
    const old = await publicTeacher("demo-teacher");
    await command({
      action: "profile-save",
      version: 0,
      data: {
        displayName: "Новое имя",
        biography: input.description + " https://t.me/private_contact",
      },
    });
    await command({ action: "profile-submit", version: 1 });
    expect((await publicTeacher("demo-teacher"))?.name).toBe(old?.name);
    const pending = await db.teacherProfileRevision.findFirstOrThrow({
      where: { profileId: teacherId, status: "PENDING_REVIEW" },
    });
    expect(pending.contactReviewRequired).toBe(true);
    expect(pending.contactFlags).toContain("MESSENGER");
    await expect(
      command({
        action: "profile-save",
        version: 0,
        data: { displayName: "Новое имя", biography: input.description },
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      contactFlags("hello @ example.test", "+7 700 000 00 00", "wa.me/demo"),
    ).toEqual(expect.arrayContaining(["EMAIL", "PHONE", "URL", "MESSENGER"]));
  });
});
it("не публикует группу без контактного телефона преподавателя", async () => {
  const { id } = await command({ action: "create", data: input });
  await db.user.update({ where: { id: teacherId }, data: { phone: null } });
  await expect(
    command({ action: "submit", id, version: 0 }),
  ).rejects.toMatchObject({ status: 400 });
  expect((await db.group.findUniqueOrThrow({ where: { id } })).status).toBe(
    "DRAFT",
  );
});

it("exam components: explicit many-to-many, server validation and legacy compatibility", async () => {
  const { seedTaxonomies } = await import("@/modules/admin/taxonomy-seed");
  await db.$transaction(seedTaxonomies, { timeout: 60000 });
  const sat = await db.examType.findUniqueOrThrow({ where: { slug: "sat" } });
  const ielts = await db.examType.findUniqueOrThrow({
    where: { slug: "ielts" },
  });
  const math = await db.examComponent.findUniqueOrThrow({
    where: { slug: "math" },
  });
  const speaking = await db.examComponent.findUniqueOrThrow({
    where: { slug: "speaking" },
  });
  const created = await command({
    action: "create",
    data: { ...input, examId: sat.id, examComponentId: math.id },
  });
  expect(
    (
      await db.groupRevision.findFirstOrThrow({
        where: { groupId: created.id },
      })
    ).examComponentId,
  ).toBe(math.id);
  await expect(
    command({
      action: "create",
      data: { ...input, examId: sat.id, examComponentId: speaking.id },
    }),
  ).rejects.toMatchObject({ status: 400 });
  expect(
    groupSchema.safeParse({ ...input, examComponentId: math.id }).success,
  ).toBe(false);
  await expect(
    command({
      action: "create",
      data: { ...input, examId: ielts.id, examComponentId: speaking.id },
    }),
  ).resolves.toHaveProperty("id");
  const old = await command({ action: "create", data: input });
  expect(
    (await db.groupRevision.findFirstOrThrow({ where: { groupId: old.id } }))
      .examComponentId,
  ).toBeNull();
  const before = await db.examComponent.count();
  await db.$transaction(seedTaxonomies, { timeout: 60000 });
  expect(await db.examComponent.count()).toBe(before);
});

it("level suggestions are deduplicated and do not modify the public dictionary", async () => {
  const before = await db.educationLevel.count();
  const [a, b] = await Promise.all([
    command({ action: "suggest-level", name: "Разговорный клуб C2" }),
    command({ action: "suggest-level", name: "Разговорный клуб C2" }),
  ]);
  expect(a.id).toBe(b.id);
  expect(await db.educationLevel.count()).toBe(before);
  expect(
    (await db.taxonomySuggestion.findUniqueOrThrow({ where: { id: a.id } }))
      .status,
  ).toBe("PENDING");
  await expect(
    teachingCommand(parent, { action: "suggest-level", name: "Чужой уровень" }),
  ).rejects.toMatchObject({ status: 403 });
});

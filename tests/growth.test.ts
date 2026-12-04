// Функции роста (решение владельца от 3 декабря 2026 года, миграция
// 202612030001_trial_lesson_and_reminders): пробное занятие и фильтры каталога,
// напоминания преподавателю о заявках без ответа, статистика для администратора,
// факты для страниц предметов, городов и «предмет в городе».
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "./fixture-db";
import { createCatalogFixture } from "../scripts/catalog-fixture";
import { hashPassword } from "@/modules/auth/password";
import { handleAuth } from "@/modules/auth/http";
import { teachingCommand } from "@/modules/teaching/service";
import { applicationCommand } from "@/modules/applications/service";
import { queueTeacherReminders } from "@/modules/applications/reminders";
import { adminStats } from "@/modules/admin/stats";
import { adminStatsData } from "@/modules/admin/service";
import sitemap from "@/app/sitemap";
import { comboMetadata, landingMetadata } from "@/components/catalog/landing";
import {
  catalog,
  comboLanding,
  indexableCombos,
  indexableTaxonomies,
  landingFacts,
  MIN_INDEX_GROUPS,
  publicGroup,
} from "@/modules/catalog/service";
import { parseFilters, type SearchParams } from "@/modules/catalog/filters";

if (
  process.env.RUN_DB_TESTS !== "1" ||
  new URL(process.env.DATABASE_URL!).pathname !== "/synyp_test" ||
  new URL(process.env.DATABASE_URL!).port !== "5434"
)
  throw new Error("Only isolated test DB");

const origin = "http://127.0.0.1:3000",
  password = "Synthetic-growth-only-2026",
  // 12:00 по Алматы (UTC+5): напоминания разрешены.
  noon = new Date("2026-12-03T07:00:00Z"),
  hour = 3600 * 1000;
let hashed = "",
  teacherId = "",
  teacher = new Headers();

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
async function parent() {
  const email = `growth-parent-${randomUUID()}@example.test`;
  const u = await db.user.create({
    data: {
      email,
      name: "Synthetic adult",
      phone: "+77000000002",
      emailVerified: true,
      role: "PARENT",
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
  return login(email);
}
async function apply(slug: string) {
  const g = await db.group.findUniqueOrThrow({ where: { slug } });
  const a = await applicationCommand(await parent(), {
    action: "apply",
    groupId: g.id,
    revisionId: g.publishedRevisionId!,
    requestId: randomUUID(),
    educationLevelId: "",
    contactConsent: true,
  });
  return a.id;
}
const outbox = () =>
  db.outboxMessage.count({ where: { subjectId: teacherId } });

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
});
afterAll(async () => {
  await db.$disconnect();
});

it("GROWTH-01 пробное занятие: сохраняется из формы, видно в каталоге и фильтруется", async () => {
  // Отметка проходит через форму преподавателя (роль приложения пишет столбец).
  const subjectId = (
    await db.subject.findFirstOrThrow({ orderBy: { slug: "asc" } })
  ).id;
  const { id } = await teachingCommand(teacher, {
    action: "create",
    data: {
      title: "Синтетическая группа с пробным",
      description:
        "Синтетическое описание группы для проверки бесплатного пробного занятия.",
      subjectId,
      levelId: "",
      examId: "",
      format: "ONLINE",
      cityId: "",
      venue: "",
      teachingLanguage: "Русский",
      timezone: "Asia/Almaty",
      startDate: "2027-01-15",
      monthlyPrice: "15000",
      capacity: 8,
      trialLesson: true,
      schedule: [{ weekday: 1, startMinute: 1080, endMinute: 1140 }],
    },
  });
  const draft = await db.groupRevision.findFirstOrThrow({
    where: { groupId: id },
  });
  expect(draft.trialLesson).toBe(true);

  // Опубликованная группа с отметкой: в данных каталога и в фильтре.
  const g3 = await db.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-3" },
  });
  await db.groupRevision.update({
    where: { id: g3.publishedRevisionId! },
    data: { trialLesson: true },
  });
  expect((await publicGroup("demo-lesson-3"))!.trialLesson).toBe(true);
  expect((await publicGroup("demo-lesson-4"))!.trialLesson).toBe(false);
  const trial = await catalog(parseFilters({ trial: "1" }));
  expect(trial.groups.map((g) => g.slug)).toEqual(["demo-lesson-3"]);
  expect(parseFilters({ trial: "yes" }).invalid).toBe(true);

  // «По выходным»: только группы с занятием в субботу или воскресенье.
  const weekend = await catalog({
    ...parseFilters({ weekday: "weekend" }),
    page: 1,
  });
  expect(weekend.total).toBeGreaterThan(0);
  for (const g of weekend.groups)
    expect(g.schedule.some((s) => s.weekday >= 6)).toBe(true);
  expect(parseFilters({ weekday: "8" }).invalid).toBe(true);
});

it("GROWTH-02 напоминания: одно письмо преподавателю, через 3 часа и сутки, не ночью", async () => {
  const at = (h: number) => new Date(noon.getTime() - h * hour);
  const created = async (id: string, h: number) =>
    db.application.update({ where: { id }, data: { createdAt: at(h) } });
  const reminders = async (id: string) =>
    (await db.application.findUniqueOrThrow({ where: { id } }))
      .teacherReminders;
  const first = await apply("demo-lesson-2");
  const second = await apply("demo-lesson-4");
  const before = await outbox();
  // 2 часа — рано.
  await created(first, 2);
  await created(second, 1.5);
  expect(await queueTeacherReminders(noon)).toBe(0);
  // Первой заявке 3,5 часа: одно письмо, и в него входит вторая (ей больше часа).
  await created(first, 3.5);
  expect(await queueTeacherReminders(noon)).toBe(1);
  expect(await outbox()).toBe(before + 1);
  expect([await reminders(first), await reminders(second)]).toEqual([1, 1]);
  const app = await db.application.findUniqueOrThrow({ where: { id: first } });
  expect(app.version).toBe(0); // открытая страница заявки не устаревает
  // Новая заявка через час после письма: не чаще одного письма за 3 часа.
  const third = await apply("demo-lesson-5");
  await created(third, 4);
  await db.application.updateMany({
    where: { id: { in: [first, second] } },
    data: { teacherRemindedAt: at(1) },
  });
  expect(await queueTeacherReminders(noon)).toBe(0);
  // Прошло 3 часа с письма — следующее письмо.
  await db.application.updateMany({
    where: { id: { in: [first, second] } },
    data: { teacherRemindedAt: at(3.5) },
  });
  expect(await queueTeacherReminders(noon)).toBe(1);
  expect(await reminders(third)).toBe(1);
  // Ночью (23:00 по Алматы) не отправляется даже то, что пора.
  await created(first, 30);
  await db.application.updateMany({ data: { teacherRemindedAt: at(20) } });
  expect(await queueTeacherReminders(new Date("2026-12-03T18:00:00Z"))).toBe(0);
  // Сутки и 12 часов после первого — второе и последнее напоминание.
  expect(await queueTeacherReminders(noon)).toBe(1);
  expect(await reminders(first)).toBe(2);
  await db.application.updateMany({ data: { teacherRemindedAt: at(20) } });
  await created(first, 60);
  // Больше двух напоминаний не бывает; отвеченные заявки не напоминаются.
  for (const id of [second, third])
    await applicationCommand(teacher, {
      action: "reject",
      id,
      version: 0,
      reason: "NO_SEATS",
    });
  expect(await queueTeacherReminders(noon)).toBe(0);
});

it("GROWTH-05 напоминания: у заблокированного преподавателя не расходуются, параллельный запуск не дублирует письмо", async () => {
  const id = await apply("demo-lesson-2");
  await db.application.update({
    where: { id },
    data: { createdAt: new Date(noon.getTime() - 4 * hour) },
  });
  const before = await outbox();
  await db.user.update({ where: { id: teacherId }, data: { suspended: true } });
  expect(await queueTeacherReminders(noon)).toBe(0);
  const app = await db.application.findUniqueOrThrow({ where: { id } });
  expect(app.teacherReminders).toBe(0); // напоминание ждёт разблокировки
  await db.user.update({
    where: { id: teacherId },
    data: { suspended: false },
  });
  const runs = await Promise.all([
    queueTeacherReminders(noon),
    queueTeacherReminders(noon),
  ]);
  expect(runs.sort()).toEqual([0, 1]);
  expect(await outbox()).toBe(before + 1);
});
it("GROWTH-03 статистика: регистрации, заявки, одобрения; только администратор", async () => {
  const id = await apply("demo-lesson-2");
  await applicationCommand(teacher, { action: "approve", id, version: 0 });
  const stats = await adminStats();
  expect(stats.periods.today!.parents).toBeGreaterThanOrEqual(1);
  expect(stats.periods.today!.applications).toBe(1);
  expect(stats.periods.week!.approvals).toBe(1);
  expect(stats.daily).toHaveLength(14);
  expect(stats.daily[0]!.applications).toBe(1);
  expect(stats.subjects).toHaveLength(1);
  expect(stats.subjects[0]).toMatchObject({ applications: 1, approvals: 1 });
  expect(stats.totals.students).toBe(1);
  // Никаких личных данных в результате.
  expect(JSON.stringify(stats)).not.toMatch(/@example\.test|\+7700/);
  await expect(adminStatsData(teacher)).rejects.toMatchObject({ status: 403 });
});

it("GROWTH-04 факты страниц предметов, городов и «предмет в городе»", async () => {
  const offline = await db.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-2" },
    include: {
      publishedRevision: { include: { subject: true, city: true } },
    },
  });
  const subject = offline.publishedRevision!.subject.slug;
  const city = offline.publishedRevision!.city!.slug;
  const bySubject = await landingFacts({ subject });
  const listed = await catalog(parseFilters({ subject }));
  expect(bySubject.total).toBe(listed.total);
  expect(bySubject.online + bySubject.offline).toBe(bySubject.total);
  expect(bySubject.related.map((r) => r.slug)).toContain(city);
  expect(bySubject.minPrice <= bySubject.maxPrice).toBe(true);
  const byCity = await landingFacts({ city });
  expect(byCity.related.map((r) => r.slug)).toContain(subject);
  const combo = await comboLanding(subject, city);
  expect(combo).not.toBeNull();
  expect(combo!.groups.every((g) => g.citySlug === city)).toBe(true);
  expect(combo!.city.name).toBe(offline.publishedRevision!.city!.name);
  expect(await comboLanding(subject, "no-such-city")).toBeNull();
  expect(await indexableCombos()).toContainEqual({ subject, city });
});
it("GROWTH-06 подборки идут в поиск и sitemap только от трёх групп", async () => {
  // Фикстура: у направления demo-lesson-2 три очные группы в городе, у demo-lesson-4 —
  // две (двенадцатая группа — черновик), в самом городе — пять.
  const revision = async (slug: string) =>
    (
      await db.group.findUniqueOrThrow({
        where: { slug },
        include: {
          publishedRevision: { include: { subject: true, city: true } },
        },
      })
    ).publishedRevision!;
  const three = (await revision("demo-lesson-2")).subject.slug;
  const two = (await revision("demo-lesson-4")).subject.slug;
  const city = (await revision("demo-lesson-2")).city!.slug;
  const props = <T>(params: T) => ({
    params: Promise.resolve(params),
    searchParams: Promise.resolve<SearchParams>({}),
  });
  const robots = async (meta: Promise<{ robots?: unknown }>) =>
    (await meta).robots;
  const listed = async () =>
    (await sitemap()).map((s) => new URL(s.url).pathname);
  const open = { index: true, follow: true };
  const hidden = { index: false, follow: true };

  expect(MIN_INDEX_GROUPS).toBe(3);
  expect(await robots(comboMetadata(props({ slug: three, city })))).toEqual(
    open,
  );
  expect(
    await robots(landingMetadata("subject", props({ slug: three }))),
  ).toEqual(open);
  expect(await robots(landingMetadata("city", props({ slug: city })))).toEqual(
    open,
  );
  // Две группы: страница открывается для посетителей, но не для поиска.
  expect(await comboLanding(two, city)).not.toBeNull();
  expect(await robots(comboMetadata(props({ slug: two, city })))).toEqual(
    hidden,
  );
  expect(
    await robots(landingMetadata("subject", props({ slug: two }))),
  ).toEqual(hidden);
  let paths = await listed();
  expect(paths).toEqual(
    expect.arrayContaining([
      `/subjects/${three}/${city}`,
      `/subjects/${three}`,
      `/cities/${city}`,
    ]),
  );
  expect(paths).not.toContain(`/subjects/${two}/${city}`);
  expect(paths).not.toContain(`/subjects/${two}`);
  expect(await indexableCombos()).not.toContainEqual({ subject: two, city });
  expect((await indexableTaxonomies()).map((t) => t.slug)).not.toContain(two);

  // Группу сняли с публикации: подборка стала тонкой и ушла из поиска,
  // страницы самих групп остались.
  await db.group.update({
    where: { slug: "demo-lesson-6" },
    data: { status: "ARCHIVED" },
  });
  expect(await robots(comboMetadata(props({ slug: three, city })))).toEqual(
    hidden,
  );
  paths = await listed();
  expect(paths).not.toContain(`/subjects/${three}/${city}`);
  expect(paths).not.toContain(`/subjects/${three}`);
  expect(paths).toContain("/groups/demo-lesson-2");
});

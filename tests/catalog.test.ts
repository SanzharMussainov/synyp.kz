import { beforeEach, afterAll, describe, it, expect } from "vitest";
import { db } from "./fixture-db";
import { createCatalogFixture } from "../scripts/catalog-fixture";
import {
  catalog,
  publicGroup,
  publicTeacher,
  facets,
  landing,
  popularCategories,
} from "@/modules/catalog/service";
import { parseFilters, tiyn, filterUrl } from "@/modules/catalog/filters";
import { publicText } from "@/modules/catalog/public-text";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";
import { publicMetadata } from "@/modules/catalog/seo";
if (
  process.env.RUN_DB_TESTS !== "1" ||
  !process.env.DATABASE_URL?.endsWith("/synyp_test")
)
  throw new Error("Только npm test с изолированной БД.");
beforeEach(async () => {
  await db.$executeRawUnsafe(
    'TRUNCATE "User", "Category", "City", "EducationLevel", "ExamType" CASCADE',
  );
  process.env.CATALOG_DEMO_MODE = "true";
  await createCatalogFixture();
});
afterAll(async () => {
  delete process.env.CATALOG_DEMO_MODE;
  await db.$disconnect();
});
describe("Публичный каталог — PostgreSQL", () => {
  it("выдаёт только публикации, пагинирует и сортирует цены", async () => {
    const first = await catalog();
    expect(first.total).toBe(11);
    expect(first.groups).toHaveLength(6);
    const second = await catalog(parseFilters({ page: "2" }));
    expect(second.groups).toHaveLength(5);
    expect(
      new Set([...first.groups, ...second.groups].map((g) => g.id)).size,
    ).toBe(11);
    const sorted = await catalog(parseFilters({ sort: "price-desc" }));
    expect(sorted.groups[0]?.monthlyPriceTiyn).toBe(2500000n);
    expect(await publicGroup("demo-lesson-12")).toBeNull();
  });
  it("фильтрует предмет, уровень, экзамен, формат, город, язык и точную цену", async () => {
    expect(
      (
        await catalog(
          parseFilters({
            subject: "demo-math",
            level: "demo-grade-9",
            exam: "demo-ent",
            format: "ONLINE",
          }),
        )
      ).total,
    ).toBe(3);
    expect(
      (await catalog(parseFilters({ city: "demo-almaty", format: "ONLINE" })))
        .total,
    ).toBe(0);
    expect(
      (
        await catalog(
          parseFilters({
            category: "demo-new-skills",
            language: "Русский",
            format: "OFFLINE",
          }),
        )
      ).total,
    ).toBe(3);
    expect(
      (await catalog(parseFilters({ minPrice: "11500", maxPrice: "11500.00" })))
        .groups[0]?.slug,
    ).toBe("demo-lesson-2");
    expect((await catalog(parseFilters({ q: "ПРОГРАММИРОВАНИЕ" }))).total).toBe(
      3,
    );
  });
  it("применяет день и время к одному слоту; исключает заполненные группы", async () => {
    expect(
      (await catalog(parseFilters({ weekday: "1", time: "morning" }))).total,
    ).toBe(1);
    expect((await catalog(parseFilters({ seats: "1" }))).total).toBe(10);
    // «Есть места» вместе с днём и временем: условие расписания работает и внутри
    // подзапроса мест (matchedGroups), и на странице за концом списка.
    // Единственная группа утра понедельника заполнена, дневная — со свободными местами.
    expect(
      (
        await catalog(
          parseFilters({ weekday: "1", time: "morning", seats: "1" }),
        )
      ).total,
    ).toBe(0);
    const slot = { weekday: "1", time: "afternoon", seats: "1" };
    expect(
      (await catalog(parseFilters({ weekday: "1", time: "afternoon" }))).total,
    ).toBe(1);
    const withSeats = await catalog(parseFilters(slot));
    expect(withSeats.total).toBe(1);
    expect(withSeats.groups).toHaveLength(1);
    expect(withSeats.groups[0]!.availableSeats).toBeGreaterThan(0);
    const beyond = await catalog(parseFilters({ ...slot, page: "5" }));
    expect(beyond.groups).toHaveLength(0);
    expect(beyond.total).toBe(1);
    const g = await publicGroup("demo-lesson-2");
    const parent = await db.user.create({
      data: {
        name: "Synthetic parent",
        email: "synthetic-parent@example.test",
      },
    });
    const rel = await db.parentGroupRelationship.create({
      data: { parentId: parent.id, groupId: g!.id },
    });
    const en = await db.enrollment.create({ data: { relationshipId: rel.id } });
    expect((await publicGroup(g!.slug))?.availableSeats).toBe(6);
    await db.enrollment.update({
      where: { id: en.id },
      data: { status: "CANCELLATION_REQUESTED" },
    });
    expect((await publicGroup(g!.slug))?.availableSeats).toBe(6);
    await db.enrollment.update({
      where: { id: en.id },
      data: { status: "CANCELLED" },
    });
    expect((await publicGroup(g!.slug))?.availableSeats).toBe(7);
  });
  it("исключает неодобренные редакции, блокировку и непроверенные контакты", async () => {
    const g = await db.group.findUniqueOrThrow({
      where: { slug: "demo-lesson-1" },
    });
    await db.groupRevision.update({
      where: { id: g.publishedRevisionId! },
      data: { status: "PENDING_REVIEW" },
    });
    expect(await publicGroup(g.slug!)).toBeNull();
    await db.groupRevision.update({
      where: { id: g.publishedRevisionId! },
      data: { status: "APPROVED", contactReviewRequired: true },
    });
    expect(await publicGroup(g.slug!)).toBeNull();
    await db.user.update({
      where: { id: g.teacherId },
      data: { suspended: true },
    });
    expect((await catalog()).total).toBe(0);
    expect(await publicTeacher("demo-teacher")).toBeNull();
    expect((await facets()).subjects).toHaveLength(0);
  });
  it("не раскрывает приватные поля и новые черновики", async () => {
    const g = await db.group.findUniqueOrThrow({
      where: { slug: "demo-lesson-1" },
    });
    const revision = await db.groupRevision.findUniqueOrThrow({
      where: { id: g.publishedRevisionId! },
    });
    await db.groupRevision.create({
      data: {
        ...revision,
        id: undefined,
        status: "DRAFT",
        title: "UNREVIEWED_SECRET_TITLE",
      },
    });
    const data = JSON.stringify(
      {
        groups: (await catalog()).groups,
        teacher: await publicTeacher("demo-teacher"),
      },
      (_, v) => (typeof v === "bigint" ? v.toString() : v),
    );
    for (const secret of [
      "catalog-fixture@example.test",
      "+77000000000",
      "SYNTHETIC_PRIVATE_NAME",
      "SYNTHETIC_UNREVIEWED_NAME",
      "UNREVIEWED_SECRET_TITLE",
      "revisionId",
    ])
      expect(data).not.toContain(secret);
    expect(
      publicText(
        "Пишите secret@example.test или +7 (700) 123-45-67 https://wa.me/77001234567",
      ),
    ).not.toMatch(/secret@|7700|123-45|wa.me/);
  });
  it("скрывает демо по умолчанию и в production; не индексирует демо", async () => {
    expect(await sitemap()).toHaveLength(0);
    expect(robots().rules).toEqual({ userAgent: "*", disallow: "/" });
    expect(
      (await publicMetadata("title", "description", "/")).robots,
    ).toMatchObject({
      index: false,
    });
    delete process.env.CATALOG_DEMO_MODE;
    expect((await catalog()).total).toBe(0);
    process.env.CATALOG_DEMO_MODE = "true";
    const old = process.env.DEPLOYMENT_ENV;
    process.env.DEPLOYMENT_ENV = "production";
    try {
      expect((await catalog()).total).toBe(0);
    } finally {
      if (old === undefined) delete process.env.DEPLOYMENT_ENV;
      else process.env.DEPLOYMENT_ENV = old;
    }
  });
  it("SEO страницы только с содержимым и публикациями; sitemap без закрытых данных", async () => {
    expect(await landing("subject", "demo-math")).not.toBeNull();
    await db.subject.update({
      where: { slug: "demo-math" },
      data: { description: "" },
    });
    expect(await landing("subject", "demo-math")).toBeNull();
    // Только изолированная тестовая БД: проверяем настоящий предикат индексации.
    await db.group.updateMany({ data: { isDemo: false } });
    await db.teacherProfile.updateMany({ data: { isDemo: false } });
    delete process.env.CATALOG_DEMO_MODE;
    const urls = (await sitemap()).map((s) => s.url);
    expect(urls.some((u) => u.endsWith("/groups/demo-lesson-1"))).toBe(true);
    expect(
      urls.some((u) =>
        /demo-lesson-12|subjects\/demo-math$|account|admin|login/.test(u),
      ),
    ).toBe(false);
    // Подборка «предмет онлайн» строится из фактов, как «предмет в городе», и описания
    // предмета не требует: три онлайн-группы — в sitemap.
    expect(urls.some((u) => u.endsWith("/subjects/demo-math/online"))).toBe(
      true,
    );
    await db.group.updateMany({ data: { status: "ARCHIVED" } });
    expect(await landing("city", "demo-almaty")).toBeNull();
    expect(await publicGroup("demo-lesson-1")).toBeNull();
  });
  it("параметризует поиск и отклоняет ошибочные фильтры", async () => {
    for (const q of ["%", "_", "' OR 1=1 --"])
      expect((await catalog(parseFilters({ q }))).total).toBe(0);
    for (const p of [
      { page: "-1" },
      { page: "1e2" },
      { format: "anything" },
      { minPrice: "-1" },
      { minPrice: "20", maxPrice: "10" },
      { q: ["a", "b"] },
      { unknown: "x" },
    ]) {
      const f = parseFilters(p);
      expect(f.invalid).toBe(true);
      expect((await catalog(f)).total).toBe(0);
    }
    expect(tiyn("123.45")).toBe(12345n);
    expect(tiyn("1.234")).toBeNull();
    expect(filterUrl(parseFilters({ q: "алгебра", page: "2" }))).toContain(
      "page=2",
    );
  });
  it("не создаёт SEO-дубли и скрывает небезопасные slug", async () => {
    const subject = await db.subject.findUniqueOrThrow({
      where: { slug: "demo-math" },
    });
    await db.city.update({
      where: { slug: "demo-almaty" },
      data: { description: subject.description.toUpperCase() + "  " },
    });
    expect(await landing("subject", "demo-math")).toBeNull();
    expect(await landing("city", "demo-almaty")).toBeNull();
    await db.group.update({
      where: { slug: "demo-lesson-1" },
      data: { slug: "private@example.test" },
    });
    expect(await publicGroup("private@example.test")).toBeNull();
  });
  it("БД запрещает неверные цены, время и привязку чужой редакции", async () => {
    const rows = await db.group.findMany({ take: 2 });
    await expect(
      db.group.update({
        where: { id: rows[0]!.id },
        data: { publishedRevisionId: rows[1]!.publishedRevisionId },
      }),
    ).rejects.toThrow();
    await expect(
      db.groupRevision.update({
        where: { id: rows[0]!.publishedRevisionId! },
        data: { monthlyPriceTiyn: -1n },
      }),
    ).rejects.toThrow();
    await expect(
      db.groupSchedule.create({
        data: {
          revisionId: rows[0]!.publishedRevisionId!,
          weekday: 9,
          startMinute: 800,
          endMinute: 700,
        },
      }),
    ).rejects.toThrow();
  });
  it("CAT-FACETS фасеты фильтра и популярные категории строятся только из публикаций", async () => {
    const options = await facets();
    expect(options.subjects.map((s) => s.slug).sort()).toEqual([
      "demo-english",
      "demo-math",
      "demo-music",
      "demo-python",
    ]);
    // Названия по алфавиту, без повторов; у онлайн-групп города нет.
    expect(options.subjects.map((s) => s.name)).toEqual(
      [...options.subjects.map((s) => s.name)].sort((a, b) =>
        a.localeCompare(b, "ru"),
      ),
    );
    expect(options.cities.map((c) => c.slug)).toEqual(["demo-almaty"]);
    expect(options.exams.map((e) => e.slug)).toEqual(["demo-ent"]);
    expect(options.languages.map((l) => l.slug).sort()).toEqual([
      "Казахский",
      "Русский",
    ]);
    expect(options.categories).toHaveLength(2);
    const popular = await popularCategories();
    expect(popular.map((c) => [c.slug, c.total])).toEqual([
      ["demo-new-skills", 8],
      ["demo-school", 3],
    ]);
    // Черновик (demo-lesson-12) и отклонённое не считаются.
    expect(popular.reduce((sum, c) => sum + c.total, 0)).toBe(
      (await catalog()).total,
    );
  });
  it("CAT-INDEX свободные места считаются по индексу ParentGroupRelationship(groupId)", async () => {
    // Без него каждый запрос каталога читает все связи для каждой группы: при 3000 групп
    // главная отвечала 500 (npm run test:load, миграция 202612040001).
    const rows = await db.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'ParentGroupRelationship'`;
    expect(
      rows.some((r) => /\("groupId"\)$/.test(r.indexdef)),
      rows.map((r) => r.indexdef).join("; "),
    ).toBe(true);
  });
});

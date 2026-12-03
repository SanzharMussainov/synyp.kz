// Подборки для поиска (решения владельца от 3 и 4 декабря 2026 года): «предмет онлайн»,
// подготовка к экзамену — общая, в городе и онлайн, — и порог индексации подборок
// MIN_INDEX_GROUPS (перенесён из ветки claude/overnight-checks, 250a8d3, тест GROWTH-06).
// Только синтетические данные фикстуры каталога.
import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "./fixture-db";
import { createCatalogFixture } from "../scripts/catalog-fixture";
import sitemap from "@/app/sitemap";
import {
  comboMetadata,
  facetMetadata,
  landingMetadata,
  seoPageLabel,
} from "@/components/catalog/landing";
import {
  comboLanding,
  facetLanding,
  indexableCombos,
  indexableTaxonomies,
  landingFacts,
  MIN_INDEX_GROUPS,
  publicCte,
  seoPagePath,
  seoPages,
  seoPagesSql,
  taxonomiesSql,
} from "@/modules/catalog/service";
import { Prisma } from "@/generated/prisma/client";
import type { SearchParams } from "@/modules/catalog/filters";
import { i18n } from "@/i18n/locale";

if (
  process.env.RUN_DB_TESTS !== "1" ||
  new URL(process.env.DATABASE_URL!).pathname !== "/synyp_test" ||
  new URL(process.env.DATABASE_URL!).port !== "5434"
)
  throw new Error("Only isolated test DB");

// Фикстура (scripts/catalog-fixture.ts), 11 опубликованных групп:
//   demo-math — 3 онлайн, все с экзаменом demo-ent («ЕНТ · демо»);
//   demo-python — 3 онлайн; demo-english — 3 очные в demo-almaty;
//   demo-music — 2 очные в demo-almaty (двенадцатая группа — черновик).
const city = "demo-almaty";
const exam = "demo-ent";
const props = <T>(params: T, searchParams: SearchParams = {}) => ({
  params: Promise.resolve(params),
  searchParams: Promise.resolve(searchParams),
});
const robots = async (meta: Promise<{ robots?: unknown }>) =>
  (await meta).robots;
const listed = async () =>
  (await sitemap()).map((s) => new URL(s.url).pathname);
const open = { index: true, follow: true };
const hidden = { index: false, follow: true };
/** Ставит экзамен опубликованной редакции группы. */
async function withExam(slug: string) {
  const g = await db.group.findUniqueOrThrow({ where: { slug } });
  const e = await db.examType.findUniqueOrThrow({ where: { slug: exam } });
  await db.groupRevision.update({
    where: { id: g.publishedRevisionId! },
    data: { examId: e.id },
  });
}

beforeEach(async () => {
  await db.$executeRawUnsafe(
    'TRUNCATE "OutboxMessage","User","Category","City","EducationLevel","ExamType","RateLimitBucket","AuditEvent" CASCADE',
  );
  process.env.CATALOG_DEMO_MODE = "false";
  await createCatalogFixture();
  await db.group.updateMany({ data: { isDemo: false } });
  await db.teacherProfile.updateMany({ data: { isDemo: false } });
});
afterAll(async () => {
  await db.$disconnect();
});

it("SEO-PAGES-01 подборки идут в поиск и sitemap только от трёх групп (GROWTH-06)", async () => {
  const three = "demo-english",
    two = "demo-music";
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
  expect(await indexableCombos()).toEqual([{ subject: three, city }]);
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

it("SEO-PAGES-02 «предмет онлайн» и экзамен: заголовок, канонический адрес, noindex", async () => {
  const meta = await facetMetadata(
    "subject-online",
    props({ slug: "demo-math" }),
  );
  expect(meta.robots).toEqual(open);
  expect(String((meta.title as { absolute: string }).absolute)).toMatch(
    /^Математика онлайн: групповые занятия для школьников · /,
  );
  expect(String(meta.alternates?.canonical)).toBe(
    "http://127.0.0.1:3000/subjects/demo-math/online",
  );
  expect(meta.description).toContain("онлайн");

  const titles = new Set<string>();
  for (const [kind, params] of [
    ["exam", { slug: exam }],
    ["exam-online", { slug: exam }],
    ["subject-online", { slug: "demo-math" }],
    ["subject-online", { slug: "demo-python" }],
  ] as const) {
    const m = await facetMetadata(kind, props(params));
    expect(m.robots).toEqual(open);
    titles.add((m.title as { absolute: string }).absolute);
  }
  // У каждой страницы — свой заголовок.
  expect(titles.size).toBe(4);
  expect(
    (await facetMetadata("exam", props({ slug: exam }))).title,
  ).toMatchObject({
    absolute: expect.stringMatching(/^Подготовка к ЕНТ · демо: /),
  });
  // ?page=1 — тот же канонический адрес, без параметра.
  expect(
    String(
      (await facetMetadata("exam", props({ slug: exam }, { page: "1" })))
        .alternates?.canonical,
    ),
  ).toBe("http://127.0.0.1:3000/exams/demo-ent");

  // Нет групп — 404, а не пустая страница.
  for (const [kind, params] of [
    ["subject-online", { slug: "demo-english" }],
    ["exam", { slug: "no-such-exam" }],
    ["exam-city", { slug: exam, city }],
    ["exam", { slug: "Bad_Slug" }],
  ] as const)
    await expect(facetMetadata(kind, props(params))).rejects.toThrow();
  // Лишние параметры адреса — тоже 404.
  await expect(
    facetMetadata("exam", props({ slug: exam }, { utm: "x" })),
  ).rejects.toThrow();

  // Онлайн-страница показывает только онлайн-группы.
  const online = await facetLanding({ subject: "demo-math", online: true });
  expect(online!.total).toBe(3);
  expect(online!.groups.every((g) => g.format === "ONLINE")).toBe(true);
  expect(online!.subject!.name).toBe("Математика");
  const facts = await landingFacts({ exam });
  expect(facts.total).toBe(3);
  expect(facts.online).toBe(3);
  expect(facts.related).toEqual([]);
});

it("SEO-PAGES-03 подготовка к экзамену в городе: noindex до трёх групп, потом в sitemap", async () => {
  await withExam("demo-lesson-2");
  const page = await facetLanding({ exam, city });
  expect(page!.total).toBe(1);
  expect(page!.city!.name).toBe("Алматы · демо");
  expect(page!.groups.every((g) => g.citySlug === city)).toBe(true);
  expect(
    await robots(facetMetadata("exam-city", props({ slug: exam, city }))),
  ).toEqual(hidden);
  expect(await listed()).not.toContain(`/exams/${exam}/${city}`);
  // На странице экзамена — город со ссылкой и онлайн-группы.
  const facts = await landingFacts({ exam });
  expect(facts.related).toEqual([
    { slug: city, name: "Алматы · демо", total: 1 },
  ]);
  expect(facts.online).toBe(3);
  expect((await landingFacts({ exam, city })).onlineElsewhere).toBe(3);

  await withExam("demo-lesson-6");
  await withExam("demo-lesson-10");
  const meta = await facetMetadata("exam-city", props({ slug: exam, city }));
  expect(meta.robots).toEqual(open);
  expect((meta.title as { absolute: string }).absolute).toMatch(
    /^Подготовка к ЕНТ · демо в городе Алматы · демо: /,
  );
  const paths = await listed();
  expect(paths).toEqual(
    expect.arrayContaining([
      `/exams/${exam}`,
      `/exams/${exam}/online`,
      `/exams/${exam}/${city}`,
      "/subjects/demo-math/online",
      "/subjects/demo-python/online",
      `/subjects/demo-english/${city}`,
      // Казахская версия — тот же список адресов.
      `/kk/exams/${exam}/${city}`,
    ]),
  );
  expect(paths).not.toContain("/subjects/demo-english/online");
  expect(paths).not.toContain("/subjects/demo-music/online");
  // Демо-группы в sitemap не попадают.
  await db.group.updateMany({ data: { isDemo: true } });
  expect((await listed()).filter((p) => /exams|online/.test(p))).toEqual([]);
});

it("SEO-PAGES-04 адреса и подписи ссылок на подборки", async () => {
  const pages = await seoPages();
  expect(pages.map(seoPagePath).sort()).toEqual(
    [
      `/exams/${exam}`,
      `/exams/${exam}/online`,
      "/subjects/demo-english/demo-almaty",
      "/subjects/demo-math/online",
      "/subjects/demo-python/online",
    ].sort(),
  );
  const ru = i18n("ru"),
    kk = i18n("kk");
  const ent = { kind: "exam-city" as const, name: "ЕНТ", cityName: "Астана" };
  expect(seoPageLabel(ent, ru)).toBe("Подготовка к ЕНТ в городе Астана");
  expect(seoPageLabel(ent, kk)).toBe("Астана қаласында ҰБТ бойынша дайындық");
  expect(
    seoPageLabel(
      { kind: "subject-online", name: "Английский язык", cityName: null },
      ru,
    ),
  ).toBe("Английский язык онлайн");
  expect(
    seoPageLabel({ kind: "exam-online", name: "ЕНТ", cityName: null }, kk),
  ).toBe("ҰБТ бойынша онлайн дайындық");
  expect(seoPagePath({ kind: "exam-city", slug: "ent", city: "astana" })).toBe(
    "/exams/ent/astana",
  );
});

it("SEO-PAGES-05 подборки для главной и каталога не считают места и рейтинг каждой группы", async () => {
  // public_groups, упомянутый в запросе несколько раз, PostgreSQL материализует целиком —
  // с подзапросами мест (Enrollment) и рейтинга (TeacherContribution) для каждой группы.
  const plan = async (sql: Prisma.Sql) =>
    JSON.stringify(
      await db.$queryRaw(Prisma.sql`EXPLAIN (FORMAT JSON) ${sql}`),
    );
  // Проверка видит эти подзапросы, когда они есть.
  expect(
    await plan(Prisma.sql`${publicCte()} SELECT * FROM public_groups`),
  ).toMatch(/"Enrollment"/);
  for (const sql of [
    seoPagesSql(),
    seoPagesSql(true),
    taxonomiesSql(),
    taxonomiesSql(true),
  ]) {
    const text = await plan(sql);
    expect(text).not.toMatch(/"Enrollment"/);
    expect(text).not.toMatch(/"TeacherContribution"/);
  }
});

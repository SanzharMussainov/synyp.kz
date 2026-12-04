import { Prisma } from "@/generated/prisma/client";
import { levelOrder } from "@/modules/catalog/presentation";
import { db } from "@/lib/db";
import { type CatalogFilters, PAGE_SIZE, parseFilters, tiyn } from "./filters";
import { publicText } from "./public-text";

export type Schedule = {
  weekday: number;
  startMinute: number;
  endMinute: number;
};
export type PublicGroup = {
  id: string;
  slug: string;
  title: string;
  description: string;
  subjectSlug: string;
  subjectName: string;
  categorySlug: string;
  categoryName: string;
  levelSlug: string | null;
  levelName: string | null;
  examSlug: string | null;
  examName: string | null;
  examComponentName?: string | null;
  examSpecification?: string | null;
  format: "ONLINE" | "OFFLINE";
  citySlug: string | null;
  cityName: string | null;
  venue: string | null;
  teachingLanguage: string;
  timezone: string;
  startDate: Date;
  monthlyPriceTiyn: bigint;
  lessonPriceTiyn: bigint | null;
  /** Первое занятие бесплатно (условие одобренной редакции). */
  trialLesson: boolean;
  capacity: number;
  availableSeats: number;
  teacherSlug: string;
  teacherName: string;
  avatarId: string | null;
  ratingSum: number;
  reviewCount: number;
  isDemo: boolean;
  publishedAt: Date;
  updatedAt: Date;
  schedule: Schedule[];
};
export type Scope = {
  subject?: string;
  city?: string;
  teacher?: string;
  slug?: string;
  realOnly?: boolean;
};
export function demoAllowed() {
  return (
    process.env.CATALOG_DEMO_MODE === "true" &&
    process.env.DEPLOYMENT_ENV !== "production"
  );
}

// Один предикат публикации для каталога, detail, фасетов, SEO и sitemap.
// SELECT намеренно не читает User.email/phone/name, Account, Session или черновые редакции.
export function publicCte(realOnly = false) {
  return Prisma.sql`WITH public_groups AS (
  SELECT g."id", g."slug", r."id" AS "revisionId", r."title", r."description",
    s."slug" AS "subjectSlug", s."name" AS "subjectName", c."slug" AS "categorySlug", c."name" AS "categoryName",
    l."slug" AS "levelSlug", l."name" AS "levelName", e."slug" AS "examSlug", e."name" AS "examName",
    ec."name" AS "examComponentName", el."specification" AS "examSpecification",
    r."format", city."slug" AS "citySlug", city."name" AS "cityName", r."venue", r."teachingLanguage",
    r."timezone", r."startDate", r."monthlyPriceTiyn", r."lessonPriceTiyn", r."trialLesson", g."capacity",
    GREATEST(g."capacity" - g."externallyOccupiedSeats" - (
      SELECT COUNT(*) FROM "Enrollment" en JOIN "ParentGroupRelationship" rel ON rel."id" = en."relationshipId"
      WHERE rel."groupId" = g."id" AND en."status" IN ('ACTIVE','CANCELLATION_REQUESTED')
    ), 0)::int AS "availableSeats",
    (SELECT id FROM "TeacherContribution" WHERE "teacherId"=p."userId" AND kind='AVATAR' AND status='APPROVED') AS "avatarId",
    (SELECT COALESCE(sum(stars),0)::int FROM "TeacherContribution" WHERE "teacherId"=p."userId" AND kind='REVIEW' AND status='APPROVED') AS "ratingSum",
    (SELECT count(*)::int FROM "TeacherContribution" WHERE "teacherId"=p."userId" AND kind='REVIEW' AND status='APPROVED') AS "reviewCount",
    p."slug" AS "teacherSlug", t."displayName" AS "teacherName", (g."isDemo" OR p."isDemo") AS "isDemo", g."publishedAt", g."updatedAt",
    COALESCE((SELECT jsonb_agg(jsonb_build_object('weekday', sc."weekday", 'startMinute', sc."startMinute", 'endMinute', sc."endMinute") ORDER BY sc."weekday", sc."startMinute") FROM "GroupSchedule" sc WHERE sc."revisionId" = r."id"), '[]'::jsonb) AS "schedule"
  FROM "Group" g JOIN "GroupRevision" r ON r."id" = g."publishedRevisionId" AND r."groupId" = g."id"
    JOIN "User" u ON u."id" = g."teacherId"
    JOIN "TeacherProfile" p ON p."userId" = u."id"
    JOIN "TeacherProfileRevision" t ON t."id" = p."publishedRevisionId" AND t."profileId" = p."userId"
    JOIN "Subject" s ON s."id" = r."subjectId" JOIN "Category" c ON c."id" = s."categoryId"
    LEFT JOIN "EducationLevel" l ON l."id" = r."levelId" LEFT JOIN "ExamType" e ON e."id" = r."examId"
    LEFT JOIN "ExamComponent" ec ON ec."id" = r."examComponentId"
    LEFT JOIN "ExamComponentLink" el ON el."examId" = r."examId" AND el."componentId" = r."examComponentId"
    LEFT JOIN "City" city ON city."id" = r."cityId"
  WHERE g."status" = 'PUBLISHED' AND g."slug" IS NOT NULL AND g."publishedAt" IS NOT NULL
    AND g."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND p."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    AND s."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND c."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    AND (city."slug" IS NULL OR city."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
    AND r."status" = 'APPROVED' AND r."approvedAt" IS NOT NULL AND NOT r."contactReviewRequired"
    AND t."status" = 'APPROVED' AND t."approvedAt" IS NOT NULL AND NOT t."contactReviewRequired"
    AND p."slug" IS NOT NULL AND u."role" = 'TEACHER' AND u."emailVerified" AND NOT u."suspended"
    AND (${!realOnly && demoAllowed()} OR (NOT g."isDemo" AND NOT p."isDemo"))
)`;
}
function conditions(f: CatalogFilters, scope: Scope) {
  const parts: Prisma.Sql[] = [];
  if (f.invalid) return Prisma.sql`FALSE`;
  const eq = (column: Prisma.Sql, value?: string) => {
    if (value) parts.push(Prisma.sql`${column} = ${value}`);
  };
  eq(Prisma.sql`"subjectSlug"`, scope.subject || f.subject);
  eq(Prisma.sql`"citySlug"`, scope.city || f.city);
  eq(Prisma.sql`"teacherSlug"`, scope.teacher);
  eq(Prisma.sql`"slug"`, scope.slug);
  eq(Prisma.sql`"categorySlug"`, f.category);
  eq(Prisma.sql`"levelSlug"`, f.level);
  eq(Prisma.sql`"examSlug"`, f.exam);
  eq(Prisma.sql`"teachingLanguage"`, f.language);
  eq(Prisma.sql`"format"::text`, f.format);
  if (f.q) {
    const pattern = `%${f.q.replace(/[\\%_]/g, "\\$&")}%`;
    parts.push(
      Prisma.sql`("title" ILIKE ${pattern} OR "description" ILIKE ${pattern} OR "subjectName" ILIKE ${pattern} OR "teacherName" ILIKE ${pattern} OR "examName" ILIKE ${pattern} OR "examComponentName" ILIKE ${pattern})`,
    );
  }
  if (f.minPrice)
    parts.push(Prisma.sql`"monthlyPriceTiyn" >= ${tiyn(f.minPrice)}`);
  if (f.maxPrice)
    parts.push(Prisma.sql`"monthlyPriceTiyn" <= ${tiyn(f.maxPrice)}`);
  if (f.seats) parts.push(Prisma.sql`"availableSeats" > 0`);
  if (f.trial) parts.push(Prisma.sql`"trialLesson"`);
  if (f.weekday || f.time) {
    const day =
      f.weekday === "weekend"
        ? Prisma.sql`sc."weekday" IN (6, 7)`
        : f.weekday
          ? Prisma.sql`sc."weekday" = ${Number(f.weekday)}`
          : Prisma.sql`TRUE`;
    const time =
      f.time === "morning"
        ? Prisma.sql`sc."startMinute" < 720`
        : f.time === "afternoon"
          ? Prisma.sql`sc."startMinute" >= 720 AND sc."startMinute" < 1080`
          : f.time === "evening"
            ? Prisma.sql`sc."startMinute" >= 1080`
            : Prisma.sql`TRUE`;
    parts.push(
      Prisma.sql`EXISTS (SELECT 1 FROM "GroupSchedule" sc WHERE sc."revisionId" = "public_groups"."revisionId" AND ${day} AND ${time})`,
    );
  }
  return parts.length ? Prisma.join(parts, " AND ") : Prisma.sql`TRUE`;
}
function safeGroup(row: PublicGroup): PublicGroup {
  // Не отдаём техническое revisionId и неизвестные поля из raw result.
  return {
    id: row.id,
    slug: row.slug,
    title: publicText(row.title),
    description: publicText(row.description),
    subjectSlug: row.subjectSlug,
    subjectName: publicText(row.subjectName),
    categorySlug: row.categorySlug,
    categoryName: publicText(row.categoryName),
    levelSlug: row.levelSlug,
    levelName: row.levelName && publicText(row.levelName),
    examSlug: row.examSlug,
    examName: row.examName && publicText(row.examName),
    examComponentName:
      row.examComponentName && publicText(row.examComponentName),
    examSpecification:
      row.examSpecification && publicText(row.examSpecification),
    format: row.format,
    citySlug: row.citySlug,
    cityName: row.cityName && publicText(row.cityName),
    venue: row.venue && publicText(row.venue),
    teachingLanguage: publicText(row.teachingLanguage),
    timezone: row.timezone,
    startDate: row.startDate,
    monthlyPriceTiyn: row.monthlyPriceTiyn,
    lessonPriceTiyn: row.lessonPriceTiyn,
    trialLesson: row.trialLesson,
    capacity: row.capacity,
    availableSeats: row.availableSeats,
    teacherSlug: row.teacherSlug,
    teacherName: publicText(row.teacherName),
    avatarId: row.avatarId,
    ratingSum: row.ratingSum,
    reviewCount: row.reviewCount,
    isDemo: row.isDemo,
    publishedAt: row.publishedAt,
    updatedAt: row.updatedAt,
    schedule: row.schedule,
  };
}
export async function catalog(filters = parseFilters(), scope: Scope = {}) {
  const where = conditions(filters, scope);
  const sort = {
    latest: Prisma.sql`"publishedAt" DESC, "id"`,
    "price-asc": Prisma.sql`"monthlyPriceTiyn" ASC, "id"`,
    "price-desc": Prisma.sql`"monthlyPriceTiyn" DESC, "id"`,
    start: Prisma.sql`"startDate" ASC, "id"`,
  }[filters.sort];
  const [count, rows] = await db.$transaction(
    [
      db.$queryRaw<{ total: number }[]>(
        Prisma.sql`${publicCte(scope.realOnly)} SELECT COUNT(*)::int AS total FROM public_groups WHERE ${where}`,
      ),
      db.$queryRaw<PublicGroup[]>(
        Prisma.sql`${publicCte(scope.realOnly)} SELECT * FROM public_groups WHERE ${where} ORDER BY ${sort} LIMIT ${PAGE_SIZE} OFFSET ${(filters.page - 1) * PAGE_SIZE}`,
      ),
    ],
    { isolationLevel: "RepeatableRead" },
  );
  return {
    groups: rows.map(safeGroup),
    total: count[0]?.total ?? 0,
    page: filters.page,
    pages: Math.ceil((count[0]?.total ?? 0) / PAGE_SIZE),
  };
}
export async function publicGroup(slug: string) {
  return (await catalog(parseFilters(), { slug })).groups[0] ?? null;
}
export type Option = { slug: string; name: string };
export async function facets() {
  const rows = await db.$queryRaw<PublicGroup[]>(
    Prisma.sql`${publicCte()} SELECT DISTINCT "subjectSlug", "subjectName", "categorySlug", "categoryName", "levelSlug", "levelName", "examSlug", "examName", "citySlug", "cityName", "teachingLanguage" FROM public_groups`,
  );
  const options = (slug: keyof PublicGroup, name: keyof PublicGroup) =>
    [
      ...new Map(
        rows
          .filter((r) => r[slug] && r[name])
          .map((r) => [
            String(r[slug]),
            { slug: String(r[slug]), name: publicText(String(r[name])) },
          ]),
      ).values(),
    ].sort((a, b) => a.name.localeCompare(b.name, "ru"));
  return {
    subjects: options("subjectSlug", "subjectName"),
    categories: options("categorySlug", "categoryName"),
    levels: levelOrder(options("levelSlug", "levelName")),
    exams: options("examSlug", "examName"),
    cities: options("citySlug", "cityName"),
    languages: options("teachingLanguage", "teachingLanguage"),
  };
}
export async function publicTeacher(slug: string) {
  const result = await catalog(parseFilters(), { teacher: slug });
  if (!result.total) return null;
  const profile = await db.teacherProfile.findUnique({
    where: { slug },
    select: {
      slug: true,
      isDemo: true,
      publishedRevision: {
        select: {
          displayName: true,
          biography: true,
          approvedAt: true,
          status: true,
          contactReviewRequired: true,
        },
      },
      user: { select: { suspended: true, emailVerified: true, role: true } },
    },
  });
  const revision = profile?.publishedRevision;
  if (
    !revision ||
    revision.status !== "APPROVED" ||
    !revision.approvedAt ||
    revision.contactReviewRequired ||
    profile.user.suspended ||
    profile.user.role !== "TEACHER" ||
    !profile.user.emailVerified ||
    (profile.isDemo && !demoAllowed())
  )
    return null;
  return {
    slug,
    name: publicText(revision.displayName),
    biography: publicText(revision.biography),
    isDemo: profile.isDemo,
    groups: result.groups,
    total: result.total,
  };
}
export async function landing(
  kind: "subject" | "city",
  slug: string,
  page = 1,
) {
  const item = (await seoTaxonomies()).find(
    (item) => item.kind === kind && item.slug === slug,
  );
  if (!item) return null;
  const result = await catalog({ ...parseFilters(), page }, { [kind]: slug });
  if (!result.total) return null;
  return {
    ...item,
    name: publicText(item.name),
    description: publicText(item.description),
    ...result,
  };
}
export async function popularCategories() {
  const rows = await db.$queryRaw<
    { slug: string; name: string; total: number }[]
  >(
    Prisma.sql`${publicCte()} SELECT "categorySlug" AS slug, "categoryName" AS name, COUNT(*)::int AS total FROM public_groups GROUP BY "categorySlug", "categoryName" ORDER BY total DESC, "categorySlug" LIMIT 8`,
  );
  return rows.map((r) => ({ ...r, name: publicText(r.name) }));
}
/**
 * Подборки — страницы предмета, города и «предмет в городе» — идут в поиск и sitemap
 * только от стольких опубликованных групп (решение владельца от 3 декабря 2026 года).
 * Подборка из одной-двух групп повторяет их страницы, а её текст собран по шаблону:
 * поисковики могут счесть такие страницы тонкими или дорвеями. Ниже порога страница
 * открывается как обычно, но с noindex и без адреса в sitemap.
 */
export const MIN_INDEX_GROUPS = 3;
export async function seoTaxonomies(realOnly = false) {
  const rows = await db.$queryRaw<
    {
      kind: "subject" | "city";
      slug: string;
      name: string;
      description: string;
      total: number;
    }[]
  >(
    Prisma.sql`${publicCte(realOnly)} SELECT 'subject' AS kind, s.slug, s.name, s.description, (SELECT count(*)::int FROM public_groups WHERE "subjectSlug"=s.slug) AS total FROM "Subject" s WHERE EXISTS (SELECT 1 FROM public_groups WHERE "subjectSlug"=s.slug) UNION ALL SELECT 'city' AS kind, c.slug, c.name, c.description, (SELECT count(*)::int FROM public_groups WHERE "citySlug"=c.slug) AS total FROM "City" c WHERE EXISTS (SELECT 1 FROM public_groups WHERE "citySlug"=c.slug)`,
  );
  const clean = rows.map((r) => ({
    ...r,
    name: publicText(r.name),
    description: publicText(r.description).trim(),
  }));
  const normalized = (text: string) =>
    text.replace(/\s+/g, " ").toLocaleLowerCase("ru");
  const frequencies = new Map<string, number>();
  for (const row of clean) {
    const key = normalized(row.description);
    frequencies.set(key, (frequencies.get(key) || 0) + 1);
  }
  return clean
    .filter(
      (r) =>
        r.description.length >= 40 &&
        frequencies.get(normalized(r.description)) === 1,
    )
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));
}
/** Страницы предметов и городов для sitemap: от MIN_INDEX_GROUPS настоящих групп. */
export async function indexableTaxonomies() {
  return (await seoTaxonomies(true)).filter(
    (item) => item.total >= MIN_INDEX_GROUPS,
  );
}
export async function indexableGroups() {
  const rows = await db.$queryRaw<PublicGroup[]>(
    Prisma.sql`${publicCte(true)} SELECT "slug", "teacherSlug", "subjectSlug", "citySlug", "updatedAt" FROM public_groups ORDER BY "id" LIMIT 45000`,
  );
  return rows;
}
export type LandingFacts = {
  total: number;
  online: number;
  offline: number;
  trial: number;
  minPrice: bigint;
  maxPrice: bigint;
  languages: string[];
  levels: string[];
  nextStart: Date | null;
  /** Subject page: its cities; city page: its subjects (offline groups). */
  related: { slug: string; name: string; total: number }[];
  /**
   * Online groups open to a visitor of this page: on a city page all online groups of
   * the site, on a subject-in-city page those of the subject (a city page lists only the
   * city's own offline groups).
   */
  onlineElsewhere: number;
};
/**
 * Facts for the texts of the subject, city and subject-in-city pages: everything comes
 * from the published groups of that scope, so the text is always true and different
 * from page to page.
 */
export async function landingFacts(scope: {
  subject?: string;
  city?: string;
}): Promise<LandingFacts> {
  const where = conditions(parseFilters(), scope);
  const [rows, related] = await db.$transaction(
    [
      db.$queryRaw<
        {
          total: number;
          online: number;
          offline: number;
          trial: number;
          minPrice: bigint | null;
          maxPrice: bigint | null;
          languages: string[] | null;
          levels: string[] | null;
          nextStart: Date | null;
        }[]
      >(
        Prisma.sql`${publicCte()} SELECT count(*)::int AS total,
          count(*) FILTER (WHERE "format" = 'ONLINE')::int AS online,
          count(*) FILTER (WHERE "format" = 'OFFLINE')::int AS offline,
          count(*) FILTER (WHERE "trialLesson")::int AS trial,
          min("monthlyPriceTiyn") AS "minPrice", max("monthlyPriceTiyn") AS "maxPrice",
          array_agg(DISTINCT "teachingLanguage") AS languages,
          array_agg(DISTINCT "levelName") FILTER (WHERE "levelName" IS NOT NULL) AS levels,
          min("startDate") FILTER (WHERE "startDate" >= ((now() AT TIME ZONE 'UTC') + interval '5 hours')::date) AS "nextStart"
        FROM public_groups WHERE ${where}`,
      ),
      scope.subject && !scope.city
        ? db.$queryRaw<{ slug: string; name: string; total: number }[]>(
            Prisma.sql`${publicCte()} SELECT "citySlug" AS slug, "cityName" AS name, count(*)::int AS total FROM public_groups WHERE "subjectSlug" = ${scope.subject} AND "citySlug" IS NOT NULL GROUP BY 1, 2 ORDER BY 3 DESC, 2`,
          )
        : scope.city && !scope.subject
          ? db.$queryRaw<{ slug: string; name: string; total: number }[]>(
              Prisma.sql`${publicCte()} SELECT "subjectSlug" AS slug, "subjectName" AS name, count(*)::int AS total FROM public_groups WHERE "citySlug" = ${scope.city} GROUP BY 1, 2 ORDER BY 3 DESC, 2`,
            )
          : db.$queryRaw<{ slug: string; name: string; total: number }[]>(
              Prisma.sql`SELECT NULL::text AS slug, NULL::text AS name, 0 AS total WHERE FALSE`,
            ),
    ],
    { isolationLevel: "RepeatableRead" },
  );
  const r = rows[0]!;
  const onlineElsewhere = scope.city
    ? (
        await db.$queryRaw<{ total: number }[]>(
          Prisma.sql`${publicCte()} SELECT count(*)::int AS total FROM public_groups WHERE "format" = 'ONLINE' AND ${scope.subject ? Prisma.sql`"subjectSlug" = ${scope.subject}` : Prisma.sql`TRUE`}`,
        )
      )[0]!.total
    : r.online;
  return {
    onlineElsewhere,
    total: r.total,
    online: r.online,
    offline: r.offline,
    trial: r.trial,
    minPrice: r.minPrice ?? 0n,
    maxPrice: r.maxPrice ?? 0n,
    languages: (r.languages ?? []).map(publicText).sort(),
    levels: levelOrder(
      (r.levels ?? []).map((name) => ({ name: publicText(name) })),
    ).map((l) => l.name),
    nextStart: r.nextStart,
    related: related.map((x) => ({ ...x, name: publicText(x.name) })),
  };
}
/** Subject-in-city page (/subjects/<subject>/<city>): names and groups, or null. */
export async function comboLanding(subject: string, city: string, page = 1) {
  const result = await catalog({ ...parseFilters(), page }, { subject, city });
  const first = result.groups[0];
  if (!result.total || !first) return null;
  return {
    subject: { slug: subject, name: first.subjectName },
    city: { slug: city, name: first.cityName ?? "" },
    ...result,
  };
}
/** Пары «предмет в городе» для sitemap: от MIN_INDEX_GROUPS настоящих групп. */
export async function indexableCombos() {
  return db.$queryRaw<{ subject: string; city: string }[]>(
    Prisma.sql`${publicCte(true)} SELECT "subjectSlug" AS subject, "citySlug" AS city FROM public_groups WHERE "citySlug" IS NOT NULL GROUP BY 1, 2 HAVING count(*) >= ${MIN_INDEX_GROUPS}::int ORDER BY 1, 2 LIMIT 5000`,
  );
}

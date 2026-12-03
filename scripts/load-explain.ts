// Part of `npm run test:load`: times the catalog queries without the page rendering
// and saves their PostgreSQL plans, to find slow queries and missing indexes.
// Read-only, runtime role, only synyp_test:5434 (e2e/guard.ts).
import { writeFileSync } from "node:fs";
import { guard } from "../e2e/guard";

guard();
const { db } = await import("../src/lib/db");
const { Prisma } = await import("../src/generated/prisma/client");
const { catalog, facets, publicGroup, publicCte } =
  await import("../src/modules/catalog/service");
const { parseFilters } = await import("../src/modules/catalog/filters");

const out = process.argv[2];
if (!out) throw Error("usage: load-explain.ts <report.json>");
const runs = Number(process.env.LOAD_EXPLAIN_RUNS || 5);
// One slow query must not hide the others: a failure is recorded with its message.
async function time(name: string, run: () => Promise<unknown>) {
  const ms: number[] = [];
  try {
    await run();
    for (let i = 0; i < runs; i++) {
      const start = performance.now();
      await run();
      ms.push(performance.now() - start);
    }
  } catch (error) {
    return { name, error: String((error as Error).message).slice(0, 300) };
  }
  ms.sort((a, b) => a - b);
  return {
    name,
    medianMs: +ms[Math.floor(runs / 2)]!.toFixed(1),
    maxMs: +ms[runs - 1]!.toFixed(1),
  };
}
const plan = async (sql: ReturnType<typeof Prisma.sql>) =>
  (
    await db.$queryRaw<{ "QUERY PLAN": string }[]>(
      Prisma.sql`EXPLAIN (ANALYZE, BUFFERS, COSTS OFF) ${sql}`,
    )
  )
    .map((r) => r["QUERY PLAN"])
    .join("\n");
try {
  // Plans first, outside a transaction: they show where the time goes even when the
  // catalog transaction itself runs out of time.
  const plans = {
    "first page": await plan(
      Prisma.sql`${publicCte()} SELECT * FROM public_groups ORDER BY "publishedAt" DESC, "id" LIMIT 6`,
    ),
    count: await plan(
      Prisma.sql`${publicCte()} SELECT COUNT(*)::int FROM public_groups`,
    ),
    "seats=1 count": await plan(
      Prisma.sql`${publicCte()} SELECT COUNT(*)::int FROM public_groups WHERE "availableSeats" > 0`,
    ),
    "group page": await plan(
      Prisma.sql`${publicCte()} SELECT * FROM public_groups WHERE "slug" = 'load-group-17' LIMIT 6`,
    ),
  };
  const subject = (
    await db.$queryRaw<{ slug: string }[]>(
      Prisma.sql`${publicCte()} SELECT "subjectSlug" AS slug FROM public_groups GROUP BY 1 ORDER BY count(*) DESC LIMIT 1`,
    )
  )[0]?.slug;
  const timings = [
    await time("catalog() без фильтров", () => catalog(parseFilters())),
    await time("catalog() предмет + онлайн + цена", () =>
      catalog(
        parseFilters({
          subject: subject ?? "",
          format: "ONLINE",
          sort: "price-asc",
        }),
      ),
    ),
    await time("catalog() есть места (seats=1)", () =>
      catalog(parseFilters({ seats: "1" })),
    ),
    await time("catalog() поиск q", () =>
      catalog(parseFilters({ q: "практика" })),
    ),
    await time("catalog() вечер выходных, стр. 3", () =>
      catalog(parseFilters({ weekday: "weekend", time: "evening", page: "3" })),
    ),
    await time("facets()", () => facets()),
    await time("publicGroup()", () => publicGroup("load-group-17")),
  ];
  writeFileSync(out, JSON.stringify({ timings, plans }, null, 2));
  for (const t of timings)
    console.log(
      "error" in t
        ? `  ${t.name}: ОШИБКА ${t.error}`
        : `  ${t.name}: медиана ${t.medianMs} мс, макс. ${t.maxMs} мс`,
    );
} finally {
  await db.$disconnect();
}

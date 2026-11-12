import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { db } from "../src/lib/db";
import { createCatalogFixture } from "./catalog-fixture";
import { checkTeachingHttp } from "./teaching-http";
import { checkApplicationsHttp } from "./applications-http";
if (
  process.env.RUN_DB_TESTS !== "1" ||
  process.env.DATABASE_URL !==
    "postgresql://synyp_test:synthetic-test-only@127.0.0.1:5434/synyp_test"
)
  throw new Error("Только изолированная тестовая БД.");
const base = "http://127.0.0.1:3002";
await db.$executeRawUnsafe(
  'TRUNCATE "User", "Category", "City", "EducationLevel", "ExamType" CASCADE',
);
await createCatalogFixture();
// Проверка production visibility только в одноразовой тестовой БД.
await db.group.updateMany({ data: { isDemo: false } });
await db.teacherProfile.updateMany({ data: { isDemo: false } });
const child = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3002",
  ],
  { env: process.env, stdio: "ignore", windowsHide: true },
);
let spawnError = false;
child.on("error", () => {
  spawnError = true;
});
async function page(path: string, status = 200) {
  const res = await fetch(base + path, {
    redirect: "manual",
    headers: { "User-Agent": "Googlebot" },
  });
  assert.equal(res.status, status, path);
  const html = await res.text();
  for (const secret of [
    "catalog-fixture@example.test",
    "+77000000000",
    "SYNTHETIC_PRIVATE_NAME",
    "SYNTHETIC_UNREVIEWED_NAME",
    "encryptedPayload",
    "passwordHash",
  ])
    assert(!html.includes(secret), `Приватное поле в ${path}`);
  return { html, res };
}
try {
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (spawnError || child.exitCode !== null)
      throw new Error("Тестовый сервер не запустился (возможно, порт занят).");
    try {
      if ((await fetch(base)).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert(ready, "Сервер не готов");
  const home = (await page("/")).html;
  assert.match(home, /Новые знания/);
  assert.match(home, /name="robots" content="index, follow"/);
  assert.match(home, /property="og:title"/);
  const list = (await page("/groups")).html;
  assert.match(list, /demo-lesson-1/);
  assert.match(list, /rel="canonical" href="http:\/\/127.0.0.1:3002\/groups"/);
  const filtered = (await page("/groups?subject=demo-math&format=ONLINE")).html;
  assert.match(filtered, /noindex, follow/);
  assert(!filtered.includes('href="/groups/demo-lesson-2"'));
  await page("/groups?page=2");
  await page("/groups?page=9999", 404);
  const group = (await page("/groups/demo-lesson-1")).html;
  assert.match(group, /Свободных мест пока нет/);
  assert.match(group, /Стоимость в месяц/);
  await page("/groups/demo-lesson-12", 404);
  await page("/groups/missing", 404);
  await page("/teachers/demo-teacher");
  await page("/teachers/demo-teacher?page=2");
  await page("/teachers/missing", 404);
  await page("/subjects/demo-math");
  await page("/cities/demo-almaty");
  await page("/subjects/missing", 404);
  const xml = (await page("/sitemap.xml")).html;
  assert(xml.includes("/groups/demo-lesson-1<"));
  assert(!xml.includes("demo-lesson-12"));
  assert(!xml.includes("/account"));
  const robot = (await page("/robots.txt")).html;
  assert.match(robot, /Disallow: \/admin/);
  assert.match(robot, /Sitemap:/);
  for (const path of ["/account", "/parent", "/teacher", "/admin"]) {
    const { res } = await page(path, 307);
    assert.match(res.headers.get("location") || "", /\/login/);
  }
  assert.match((await page("/login")).html, /noindex/);
  await checkTeachingHttp(base);
  await checkApplicationsHttp(base);
  await db.subject.update({
    where: { slug: "demo-math" },
    data: { description: "" },
  });
  await page("/subjects/demo-math", 404);
  await db.group.updateMany({ data: { status: "ARCHIVED" } });
  await page("/groups/demo-lesson-1", 404);
  await page("/teachers/demo-teacher", 404);
  await page("/cities/demo-almaty", 404);
  assert(!(await page("/sitemap.xml")).html.includes("demo-lesson"));
  console.log(
    "PASS: production HTTP — SSR, каталог/пагинация/фильтры, group/teacher/SEO 404, canonical/OG/noindex, sitemap/robots, приватность и серверная защита 4 кабинетов.",
  );
} finally {
  child.kill();
  await db.$disconnect();
}

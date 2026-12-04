// npm run test:load — load check of the production build against synyp_test:5434 only.
// Needs a build of the current code (`npm run build` with a test DATABASE_URL, as in
// test:all) and the shared test lock (docs/SAFE_LOCAL_COMMANDS.md). Seeds synthetic data
// (scripts/load-fixture.ts), starts `next start` on 127.0.0.1:3003, runs autocannon
// scenarios one after another and saves test-results/load/report.json.
// Options: LOAD_DURATION (s, default 15), LOAD_CONNECTIONS (default 10).
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { createServer } from "node:net";
import { spawn, spawnSync } from "node:child_process";
import autocannon from "autocannon";
import pg from "pg";
import { setupRoles } from "./security-test-env.mjs";

const ORIGIN = "http://127.0.0.1:3003";
const duration = Number(process.env.LOAD_DURATION || 15);
const connections = Number(process.env.LOAD_CONNECTIONS || 10);
if (!existsSync(".next/BUILD_ID"))
  throw Error(
    "Нет сборки: сначала npm run build с тестовым DATABASE_URL (см. docs/SAFE_LOCAL_COMMANDS.md).",
  );
// Fixed isolation boundary, as in scripts/test-e2e.mjs: never .env.local or toptap_dev.
const env = {
  ...process.env,
  DATABASE_URL:
    "postgresql://synyp_test:synthetic-test-only@127.0.0.1:5434/synyp_test",
  SYNYP_AVATAR_ROOT: await mkdtemp(
    path.join(os.tmpdir(), "synyp-load-avatars-"),
  ),
  RUN_DB_TESTS: "1",
  AUTH_SECRET: "synthetic-test-secret-that-is-longer-than-32",
  MAIL_ENCRYPTION_KEY: "a".repeat(64),
  APP_ORIGIN: ORIGIN,
  SITE_URL: ORIGIN,
  CATALOG_DEMO_MODE: "false",
  DEPLOYMENT_ENV: "test",
  SMTP_MODE: "local",
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: "1025",
  NEXT_TELEMETRY_DISABLED: "1",
};
await setupRoles(env);
const tsx = (script, ...args) => {
  const r = spawnSync(process.execPath, ["--import", "tsx", script, ...args], {
    env,
    stdio: "inherit",
    windowsHide: true,
  });
  if (r.status !== 0) throw Error(script + " failed");
};
tsx("scripts/load-fixture.ts");

const fixture = new pg.Client({ connectionString: env.FIXTURE_DATABASE_URL });
await fixture.connect();
const one = async (sql) => (await fixture.query(sql)).rows[0];
const sample = await one(`SELECT
  (SELECT s.slug FROM "Subject" s JOIN "GroupRevision" r ON r."subjectId"=s.id GROUP BY s.slug ORDER BY count(*) DESC LIMIT 1) AS subject,
  (SELECT c.slug FROM "City" c JOIN "GroupRevision" r ON r."cityId"=c.id GROUP BY c.slug ORDER BY count(*) DESC LIMIT 1) AS city,
  (SELECT count(*)::int FROM "Group" WHERE slug LIKE 'load-group-%') AS groups`);

// Never reuse or stop somebody else's server on 3003.
await new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once("error", () =>
    reject(
      Error(
        "Порт 3003 занят: нагрузку запускать только под общей блокировкой.",
      ),
    ),
  );
  probe.listen(3003, "127.0.0.1", () => probe.close(resolve));
});
mkdirSync("test-results/load", { recursive: true });
// Server errors (without request bodies) for diagnosis: test-results/load/server.log.
const log = openSync("test-results/load/server.log", "w");
const serverEnv = { ...env, NODE_ENV: "production" };
for (const key of [
  "FIXTURE_DATABASE_URL",
  "FINANCE_ADMIN_DATABASE_URL",
  "TEST_DATABASE_URL",
  "MIGRATION_DATABASE_URL",
])
  delete serverEnv[key];
const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3003",
  ],
  { env: serverEnv, stdio: ["ignore", log, log], windowsHide: true },
);
const stop = () => {
  if (server.exitCode === null) server.kill();
};
process.on("exit", stop);

const results = [];
class Skip extends Error {}
try {
  let ready = false;
  for (let i = 0; i < 120 && !ready; i++) {
    if (server.exitCode !== null)
      throw Error("Тестовый Next.js не запустился.");
    try {
      ready = (await fetch(ORIGIN + "/api/health")).ok;
    } catch {}
    if (!ready) await new Promise((r) => setTimeout(r, 500));
  }
  if (!ready) throw Error("Тестовый Next.js не готов.");

  const groupPath = () =>
    "/groups/load-group-" + Math.floor(Math.random() * sample.groups);
  const scenarios = [
    { name: "Главная /", path: "/" },
    { name: "Главная /kk", path: "/kk" },
    { name: "Каталог без фильтров", path: "/groups" },
    {
      name: "Каталог: предмет, онлайн, цена по возрастанию",
      path: `/groups?subject=${sample.subject}&format=ONLINE&sort=price-asc`,
    },
    {
      name: "Каталог: город, вечер выходных, стр. 2",
      path: `/groups?city=${sample.city}&weekday=weekend&time=evening&page=2`,
    },
    { name: "Каталог: есть места", path: "/groups?seats=1" },
    {
      name: "Каталог: поиск",
      path: "/groups?q=%D0%BF%D1%80%D0%B0%D0%BA%D1%82%D0%B8%D0%BA%D0%B0",
    },
    { name: "Страница группы (случайная из всех)", path: groupPath },
    { name: "/api/health", path: "/api/health" },
  ];
  // LOAD_ONLY=<part of a name>: only matching scenarios (for diagnosis).
  const only = process.env.LOAD_ONLY;
  for (const s of scenarios.filter((x) => !only || x.name.includes(only))) {
    const fixed = typeof s.path === "string";
    // Warm-up: the first request of each route loads its code.
    await fetch(ORIGIN + (fixed ? s.path : s.path())).then((r) => r.text());
    results.push(
      summarize(
        s.name,
        await autocannon({
          url: ORIGIN,
          connections,
          duration,
          requests: [
            fixed
              ? { method: "GET", path: s.path }
              : {
                  method: "GET",
                  setupRequest: (req) => ({ ...req, path: s.path() }),
                },
          ],
        }),
      ),
    );
    console.log(format(results.at(-1)));
  }

  if (only && !"Гостевая заявка".includes(only)) throw new Skip();
  // Guest application: every request a new phone and requestId, as many people at once.
  // The rate limits (src/modules/applications/guest.ts) must hold under concurrency:
  // at most 120 stored per 15 minutes site-wide, 30 per group per day.
  const target = await one(
    `SELECT g.id, g."publishedRevisionId" AS "revisionId" FROM "Group" g WHERE g.slug='load-group-1'`,
  );
  const otherGroups = (
    await fixture.query(
      `SELECT g.id, g."publishedRevisionId" AS "revisionId" FROM "Group" g WHERE g.slug LIKE 'load-group-%' ORDER BY g.slug LIMIT 50`,
    )
  ).rows;
  const before = Number(
    (
      await one(
        `SELECT count(*) AS n FROM "Application" WHERE "guestName" IS NOT NULL`,
      )
    ).n,
  );
  let n = 0;
  const guestBody = () => {
    const g = n % 2 === 0 ? target : otherGroups[n % otherGroups.length];
    n++;
    return JSON.stringify({
      groupId: g.id,
      revisionId: g.revisionId,
      requestId: randomUUID(),
      educationLevelId: "",
      name: "Нагрузка",
      phone: "+7701" + String(1000000 + n).slice(-7),
      consent: true,
      website: "",
    });
  };
  const guest = await autocannon({
    url: ORIGIN,
    connections,
    duration,
    requests: [
      {
        method: "POST",
        path: "/api/guest-applications",
        headers: { "content-type": "application/json", origin: ORIGIN },
        setupRequest: (req) => ({ ...req, body: guestBody() }),
      },
    ],
  });
  const stored =
    Number(
      (
        await one(
          `SELECT count(*) AS n FROM "Application" WHERE "guestName" IS NOT NULL`,
        )
      ).n,
    ) - before;
  const toTarget = Number(
    (
      await one(
        `SELECT count(*) AS n FROM "Application" a JOIN "ParentGroupRelationship" r ON r.id=a."relationshipId" WHERE r."groupId"='${target.id}' AND a."guestName" IS NOT NULL`,
      )
    ).n,
  );
  const g = summarize("Гостевая заявка POST (ограничение частоты)", guest);
  g.stored = stored;
  g.storedToOneGroup = toTarget;
  g.limitsHeld = stored <= 120 && toTarget <= 30;
  results.push(g);
  console.log(
    format(g) +
      `\n    сохранено заявок: ${stored} (предел 120 за 15 мин), в одну группу: ${toTarget} (предел 30 в сутки) — ${g.limitsHeld ? "пределы соблюдены" : "ПРЕДЕЛ НАРУШЕН"}`,
  );
} catch (error) {
  if (!(error instanceof Skip)) throw error;
} finally {
  stop();
  await fixture.end();
}

// Database side without rendering: query timings and plans.
const explainFile = "test-results/load/db-plans.json";
console.log("\nЗапросы каталога в PostgreSQL (без отрисовки страницы):");
tsx("scripts/load-explain.ts", explainFile);
const report = {
  when: new Date().toISOString(),
  conditions: {
    duration,
    connections,
    cpus: os.cpus().length,
    loadavgNote: "Windows: другие сессии могли нагружать ЦП одновременно",
    data: sample,
  },
  results,
  database: JSON.parse(readFileSync(explainFile, "utf8")),
};
writeFileSync("test-results/load/report.json", JSON.stringify(report, null, 2));
console.log("\nОтчёт: test-results/load/report.json");
if (results.some((r) => r.errors || r.status5xx || r.limitsHeld === false))
  process.exit(1);

function summarize(name, r) {
  return {
    name,
    rps: Math.round(r.requests.average),
    p50: r.latency.p50,
    p90: r.latency.p90,
    p99: r.latency.p99,
    max: r.latency.max,
    total: r.requests.total,
    status2xx: r["2xx"],
    status4xx: r["4xx"],
    status5xx: r["5xx"],
    errors: r.errors + r.timeouts,
  };
}
function format(r) {
  return `${r.name}: ${r.rps} запр./с; задержка p50 ${r.p50} мс, p90 ${r.p90} мс, p99 ${r.p99} мс, макс. ${r.max} мс; 2xx ${r.status2xx}, 4xx ${r.status4xx}, 5xx ${r.status5xx}, ошибок ${r.errors}`;
}

// Test-only check of the readiness logic with the REAL Prisma CLI:
// 10 migrations (state of the main local database) must be reported incompatible,
// all migrations of this branch compatible. Then `prisma migrate diff` from the migrated
// database to prisma/schema.prisma must not mention the week revision tables (their SQL
// is hand-written; triggers and CHECK constraints are outside Prisma). Works only in the isolated test-db
// container on 127.0.0.1:5434 and only with the throwaway database synyp_compat.
//   npm run test:env && node scripts/test-schema-compat.mjs
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { setupRoles } from "./security-test-env.mjs";

const admin = "postgresql://synyp_test:synthetic-test-only@127.0.0.1:5434";
const database = "synyp_compat_" + randomUUID().replaceAll("-", "");
const target = `${admin}/${database}`;
const root = process.cwd();
const all = readdirSync("prisma/migrations")
  .filter((name) => /^\d{12}_[a-z0-9_]+$/.test(name))
  .sort();
const tmp = mkdtempSync(path.join(os.tmpdir(), "synyp-compat-"));
function config(name, migrations) {
  const dir = path.join(tmp, name);
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "prisma.config.mjs");
  writeFileSync(
    file,
    `export default ${JSON.stringify({
      schema: path.join(root, "prisma", "schema.prisma"),
      migrations: { path: migrations },
      datasource: { url: target },
    })};\n`,
  );
  return file;
}
const ten = path.join(tmp, "ten-migrations");
for (const name of all.slice(0, 10)) {
  mkdirSync(path.join(ten, name), { recursive: true });
  copyFileSync(
    path.join("prisma/migrations", name, "migration.sql"),
    path.join(ten, name, "migration.sql"),
  );
}
copyFileSync(
  "prisma/migrations/migration_lock.toml",
  path.join(ten, "migration_lock.toml"),
);
const step = (label, command, args, env = {}) => {
  const result = spawnSync(command, args, {
    env: { ...process.env, ...env },
    stdio: "inherit",
    windowsHide: true,
  });
  console.log(`== ${label}: код ${result.status}`);
  return result.status;
};
const client = new pg.Client({ connectionString: `${admin}/postgres` });
await client.connect();
let ok = false;
let created = false;
const image = process.env.SYNYP_COMPAT_RUNTIME_IMAGE;
let container;
const docker = (args, env = process.env) =>
  execFileSync("docker", args, { env, stdio: "pipe", windowsHide: true })
    .toString()
    .trim();
async function health(expected) {
  if (!image) return true;
  if (!/^synyp-runtime:[a-f0-9]{7,40}$/.test(image))
    throw Error("Expected a local review image");
  if (!container) {
    const env = {
      ...process.env,
      DATABASE_URL: admin + "/synyp_test",
      APP_ORIGIN: "http://127.0.0.1:3000",
      AUTH_SECRET: "synthetic-health-secret-for-isolated-testing",
      DEPLOYMENT_ENV: "test",
    };
    await setupRoles(env);
    const url = new URL(env.DATABASE_URL);
    url.hostname = "test-db";
    url.port = "5432";
    url.pathname = "/" + database;
    env.DATABASE_URL = url.href;
    const fixture = new pg.Client({ connectionString: target });
    await fixture.connect();
    try {
      await fixture.query(
        'GRANT USAGE ON SCHEMA public TO synyp_runtime; GRANT SELECT ON "CommissionPolicy" TO synyp_runtime; GRANT SELECT (migration_name,finished_at,rolled_back_at) ON "_prisma_migrations" TO synyp_runtime',
      );
    } finally {
      await fixture.end();
    }
    container = docker(
      [
        "run",
        "-d",
        "--network",
        "toptap-dev_default",
        "--read-only",
        "--tmpfs",
        "/tmp",
        ...[
          "DATABASE_URL",
          "APP_ORIGIN",
          "AUTH_SECRET",
          "DEPLOYMENT_ENV",
        ].flatMap((key) => ["-e", key]),
        image,
      ],
      env,
    );
  }
  for (let i = 0; i < 15; i++) {
    try {
      const result = docker([
        "exec",
        container,
        "node",
        "-e",
        "fetch('http://127.0.0.1:3000/api/health').then(async r=>console.log(JSON.stringify([r.status,await r.json()]))).catch(()=>process.exit(1))",
      ]);
      console.log("GET /api/health", result);
      return result === JSON.stringify([expected, { ready: expected === 200 }]);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  return false;
}
try {
  await client.query("CREATE DATABASE " + database);
  created = true;
  const prisma = [path.join(root, "node_modules/prisma/build/index.js")];
  const check = ["--import", "tsx", "scripts/schema-check.ts"];
  const env = { SCHEMA_CHECK_DATABASE_URL: target };
  const results = [
    step("prisma migrate deploy, 10 миграций", process.execPath, [
      ...prisma,
      "migrate",
      "deploy",
      "--config",
      config("ten", ten),
    ]) === 0,
    step(
      "db:schema-check, ожидается 1 (несовместима)",
      process.execPath,
      check,
      env,
    ) === 1,
    await health(503),
    step("prisma migrate deploy, все миграции", process.execPath, [
      ...prisma,
      "migrate",
      "deploy",
      "--config",
      config("all", path.join(root, "prisma", "migrations")),
    ]) === 0,
    step(
      "db:schema-check, ожидается 0 (совместима)",
      process.execPath,
      check,
      env,
    ) === 0,
    await health(200),
  ];
  const diff = spawnSync(
    process.execPath,
    [
      ...prisma,
      "migrate",
      "diff",
      "--from-config-datasource",
      "--to-schema",
      path.join(root, "prisma", "schema.prisma"),
      "--script",
      "--config",
      config("diff", path.join(root, "prisma", "migrations")),
    ],
    { encoding: "utf8", windowsHide: true },
  );
  console.log(diff.stdout, diff.stderr);
  const revisionDrift = /CommissionWeekRevision/.test(diff.stdout);
  console.log(
    `== prisma migrate diff: код ${diff.status}, расхождение по таблицам пересмотра: ${revisionDrift ? "есть" : "нет"}`,
  );
  results.push(diff.status === 0 && !revisionDrift);
  ok = results.every(Boolean);
} finally {
  if (container) docker(["rm", "-f", container]);
  if (created) await client.query("DROP DATABASE " + database);
  await client.end();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(
  ok
    ? "PASS: 10 миграций — несовместима, все — совместима, таблицы пересмотра совпадают со схемой."
    : "FAIL",
);
process.exitCode = ok ? 0 : 1;

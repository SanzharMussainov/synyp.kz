// Test-only check of the readiness logic with the REAL Prisma CLI:
// 10 migrations (state of the main local database) must be reported incompatible,
// all migrations of this branch compatible. Then `prisma migrate diff` from the migrated
// database to prisma/schema.prisma must not mention the week revision tables (their SQL
// is hand-written; triggers and CHECK constraints are outside Prisma). Works only in the isolated test-db
// container on 127.0.0.1:5434 and only with the throwaway database synyp_compat.
//   npm run test:env && node scripts/test-schema-compat.mjs
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";

const admin = "postgresql://synyp_test:synthetic-test-only@127.0.0.1:5434";
const target = `${admin}/synyp_compat`;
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
for (const name of all.slice(0, 10))
  cpSync(path.join("prisma/migrations", name), path.join(ten, name), {
    recursive: true,
  });
cpSync(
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
try {
  await client.query("DROP DATABASE IF EXISTS synyp_compat WITH (FORCE)");
  await client.query("CREATE DATABASE synyp_compat");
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
  await client.query("DROP DATABASE IF EXISTS synyp_compat WITH (FORCE)");
  await client.end();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(
  ok
    ? "PASS: 10 миграций — несовместима, все — совместима, таблицы пересмотра совпадают со схемой."
    : "FAIL",
);
process.exitCode = ok ? 0 : 1;

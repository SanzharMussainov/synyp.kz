// Moving an EXISTING Synyp database (toptap_dev) to this build, for real. Used by
// scripts/migrate-main-database.mjs (Windows, after a verified rehearsal and a fresh
// backup) and by the isolated test harness. The same steps as the rehearsal
// (scripts/main-migration-rehearsal.mjs), with two differences:
//  * existing passwords are never changed: synyp_migrator and synyp_runtime connect with
//    the credentials the caller already has; only the NEW role synyp_finance_admin gets a
//    new random password, returned to the caller once;
//  * migrations come from the committed tree (exportCommittedPrisma), not from the
//    Windows working copy, so their checksums do not depend on line endings.
// Prints checks, migration names and SQLSTATEs only.
import { randomBytes } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { requiredMigrations, roleChecks } from "./main-migration-rehearsal.mjs";
import pg from "pg";

/** Writes prisma/ and prisma.config.ts exactly as committed in HEAD into target. */
export function exportCommittedPrisma(projectDir, target) {
  const git = (args, opts = {}) =>
    execFileSync("git", args, {
      cwd: projectDir,
      maxBuffer: 64 * 1024 * 1024,
      ...opts,
    });
  const entries = git([
    "ls-tree",
    "-r",
    "-z",
    "HEAD",
    "--",
    "prisma",
    "prisma.config.ts",
  ])
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .map((line) => {
      const [meta, file] = line.split("\t");
      return { type: meta.split(" ")[1], id: meta.split(" ")[2], file };
    })
    .filter((e) => e.type === "blob");
  for (const e of entries) {
    const out = path.join(target, ...e.file.split("/"));
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, git(["cat-file", "blob", e.id]), { flag: "wx" });
  }
  return entries.length;
}

const sqlFile = (projectDir, name) =>
  readFileSync(path.join(projectDir, "ops/postgres", name), "utf8").replace(
    /^\\set ON_ERROR_STOP on\s*$/gm,
    "",
  );

/**
 * @param {object} o
 * @param {(sql: string) => Promise<string[]> | string[]} o.sql DBA session, one line per row
 * @param {string} o.migratorUrl existing credentials of synyp_migrator
 * @param {string} o.runtimeUrl existing credentials of synyp_runtime
 * @param {(password: string) => string} o.financeAdminUrl
 * @param {string} o.prismaConfig path of the exported prisma.config.ts
 * @param {string} o.projectDir
 * @param {string} [o.financeAdminPassword] existing password of synyp_finance_admin
 *   (update of an already moved database); when absent a new one is set
 * @param {Record<string,string>} [o.prismaEnv]
 * @param {(line: string) => void} [o.log]
 */
export async function migrateExisting(o) {
  const log = o.log ?? ((line) => console.log(line));
  const required = requiredMigrations(o.projectDir);
  const summary = { stage: "baseline", checks: [] };
  const check = (name, ok, detail = "") => {
    summary.checks.push({ name, ok, detail });
    log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ": " + detail : ""}`);
    if (!ok) throw new Error(name);
  };
  const sql = async (text) => (await o.sql(text)).filter((l) => l !== "");
  const scalar = async (text) => (await sql(text))[0];

  // ---- Baseline.
  const roles = await sql(
    "SELECT rolname FROM pg_roles WHERE rolname IN ('synyp_owner','synyp_migrator','synyp_runtime','synyp_finance_admin') ORDER BY 1",
  );
  check(
    "Synyp roles of the cutover exist",
    ["synyp_migrator", "synyp_owner", "synyp_runtime"].every((r) =>
      roles.includes(r),
    ),
    roles.join(", "),
  );
  check(
    "No other client sessions",
    (await scalar(
      "SELECT count(*) FROM pg_stat_activity WHERE backend_type = 'client backend' AND pid <> pg_backend_pid() AND datname = current_database()",
    )) === "0",
  );
  const migrations = async () =>
    (
      await sql(
        `SELECT migration_name || '|' || (finished_at IS NOT NULL AND rolled_back_at IS NULL) FROM "_prisma_migrations" ORDER BY migration_name`,
      )
    ).map((l) => ({ name: l.split("|")[0], ok: l.endsWith("|true") }));
  const before = await migrations();
  summary.migrationsBefore = before.length;
  check(
    "No failed or half-applied migrations",
    before.every((m) => m.ok),
  );
  check(
    "Applied migrations are a prefix of this build",
    before.every((m, i) => m.name === required[i]),
    `${before.length} of ${required.length}`,
  );
  const digestSql = (
    await sql(sqlFile(o.projectDir, "original-columns.sql"))
  ).join("\n");
  const dataBefore = await sql(digestSql);
  summary.tables = dataBefore.length;

  // ---- Prerequisites (owner decision: pgcrypto in the main database) and the new role.
  summary.stage = "prerequisites";
  await sql(sqlFile(o.projectDir, "main-db-prerequisites.sql"));
  await sql(sqlFile(o.projectDir, "finance-admin-role.sql"));

  // ---- Migrations from the committed tree, as synyp_migrator (role synyp_owner).
  summary.stage = "migrate deploy";
  const prisma = spawnSync(
    process.execPath,
    [
      path.join(o.projectDir, "node_modules/prisma/build/index.js"),
      "migrate",
      "deploy",
      "--config",
      o.prismaConfig,
    ],
    {
      cwd: o.projectDir,
      env: {
        ...process.env,
        ...o.prismaEnv,
        MIGRATION_DATABASE_URL: o.migratorUrl,
      },
      encoding: "utf8",
      windowsHide: true,
    },
  );
  const output = `${prisma.stdout}\n${prisma.stderr}`;
  summary.applied = [...output.matchAll(/Applying migration `([^`]+)`/g)].map(
    (m) => m[1],
  );
  if (prisma.status !== 0)
    log(
      output
        .split("\n")
        .filter((l) =>
          /Error|error|P30|failed|Migration name|Database error/.test(l),
        )
        .slice(0, 20)
        .join("\n"),
    );
  check(
    "prisma migrate deploy",
    prisma.status === 0,
    `${summary.applied.length} migrations applied`,
  );

  // ---- Grants as the schema owner, each file in one transaction.
  summary.stage = "grants";
  const migrator = new pg.Client({ connectionString: o.migratorUrl });
  await migrator.connect();
  try {
    for (const file of ["runtime-grants.sql", "finance-admin-grants.sql"])
      await migrator.query(`BEGIN;\n${sqlFile(o.projectDir, file)}\nCOMMIT;`);
  } finally {
    await migrator.end();
  }

  // ---- The new role's password (hex only), returned once to the caller. A later
  // update of an already moved database keeps the existing password.
  summary.stage = "finance admin credentials";
  const password = o.financeAdminPassword ?? randomBytes(32).toString("hex");
  if (!o.financeAdminPassword)
    await sql(`ALTER ROLE synyp_finance_admin PASSWORD '${password}'`);

  // ---- Verification.
  summary.stage = "verification";
  const after = await migrations();
  check(
    "All migrations of this build applied",
    after.length === required.length &&
      after.every((m, i) => m.ok && m.name === required[i]),
    `${after.length} of ${required.length}`,
  );
  const dataAfter = await sql(digestSql);
  const changed = dataBefore
    .filter((l, i) => l !== dataAfter[i])
    .map((l) => l.split("|")[0]);
  check(
    "Original columns of every table unchanged",
    changed.length === 0,
    changed.length
      ? "changed: " + changed.join(", ")
      : `${dataBefore.length} tables`,
  );
  check(
    "pgcrypto in synyp_crypto, synyp_admin owned by synyp_owner",
    (await scalar(
      "SELECT count(*) FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pgcrypto' AND n.nspname = 'synyp_crypto'",
    )) === "1" &&
      (await scalar(
        "SELECT count(*) FROM pg_namespace WHERE nspname = 'synyp_admin' AND nspowner = 'synyp_owner'::regrole",
      )) === "1",
  );
  check(
    "Week revision history passes the strict check",
    (await scalar(
      "SELECT count(*) FROM synyp_admin.week_revision_violations()",
    )) === "0",
  );
  for (const c of await roleChecks(o.runtimeUrl, o.financeAdminUrl(password)))
    check(c.name, c.ok, c.detail);
  summary.administrators = Number(
    await scalar(`SELECT count(*) FROM "User" WHERE "role" = 'ADMIN'`),
  );
  summary.administratorsWithFactor = Number(
    await scalar("SELECT count(*) FROM synyp_admin.mfa_factor"),
  );
  summary.stage = "done";
  summary.passed = true;
  return { summary, financeAdminPassword: password };
}

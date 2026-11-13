// Rehearsal of moving an existing Synyp database (toptap_dev, 10 migrations) to the
// current schema, run ONLY against a throwaway copy. Shared by
// scripts/rehearse-main-migration.mjs (Windows, Docker copy of the toptap_dev volume)
// and by the isolated test harness. Prints counts, migration names and SQLSTATEs only:
// no personal data, password or connection string leaves this module.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import pg from "pg";

const ROLES = ["synyp_migrator", "synyp_runtime", "synyp_finance_admin"];

/** Migration names this build requires, in order (src/lib/schema-manifest.ts). */
export function requiredMigrations(projectDir) {
  const text = readFileSync(
    path.join(projectDir, "src/lib/schema-manifest.ts"),
    "utf8",
  );
  return [...text.matchAll(/"(\d{12}_[a-z0-9_]+)"/g)].map((m) => m[1]);
}

const sqlFile = (projectDir, name) =>
  readFileSync(path.join(projectDir, "ops/postgres", name), "utf8")
    // psql-only lines; every file used here is otherwise plain SQL.
    .replace(/^\\set ON_ERROR_STOP on\s*$/gm, "");

async function connect(url) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  return c;
}

/** SQLSTATE of a statement, rolled back either way. */
async function attempt(client, sql, params = []) {
  await client.query("BEGIN");
  try {
    await client.query(sql, params);
    return "ok";
  } catch (e) {
    return e.code ?? "error";
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
  }
}

/**
 * @param {object} o
 * @param {string} o.dbaUrl superuser of the COPY
 * @param {(role: string, password: string) => string} o.roleUrl
 * @param {string} o.projectDir
 * @param {Record<string,string>} [o.prismaEnv] extra environment for Prisma
 * @param {(line: string) => void} [o.log]
 */
export async function rehearse(o) {
  const log = o.log ?? ((line) => console.log(line));
  const target = new URL(o.dbaUrl);
  // Never the main database itself: it is published on 5433.
  if (
    !["127.0.0.1", "localhost"].includes(target.hostname) ||
    target.port === "5433"
  )
    throw new Error("The rehearsal runs only against a local throwaway copy");
  const required = requiredMigrations(o.projectDir);
  const summary = { stage: "baseline", checks: [] };
  const check = (name, ok, detail = "") => {
    summary.checks.push({ name, ok, detail });
    log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ": " + detail : ""}`);
    return ok;
  };
  const dba = await connect(o.dbaUrl);
  try {
    // ---- Baseline: what the copy holds before anything is changed.
    const roles = (
      await dba.query(
        "SELECT rolname FROM pg_roles WHERE rolname LIKE 'synyp\\_%' ORDER BY 1",
      )
    ).rows.map((r) => r.rolname);
    summary.rolesBefore = roles;
    if (
      !check(
        "Synyp roles of the cutover exist",
        ["synyp_migrator", "synyp_owner", "synyp_runtime"].every((r) =>
          roles.includes(r),
        ),
        roles.join(", "),
      )
    )
      throw new Error("roles");
    const applied = async () =>
      (
        await dba.query(
          `SELECT migration_name, finished_at IS NOT NULL AND rolled_back_at IS NULL AS ok
           FROM "_prisma_migrations" ORDER BY migration_name`,
        )
      ).rows;
    const before = await applied();
    summary.migrationsBefore = before.filter((r) => r.ok).length;
    if (
      !check(
        "No failed or half-applied migrations",
        before.every((r) => r.ok),
      ) ||
      !check(
        "Applied migrations are a prefix of this build",
        before.every((r, i) => r.migration_name === required[i]),
        `${before.length} of ${required.length}`,
      )
    )
      throw new Error("migrations");
    // Every original column of every table, hashed (ops/postgres/original-columns.sql).
    const digestSql = (
      await dba.query(sqlFile(o.projectDir, "original-columns.sql"))
    ).rows.map((r) => Object.values(r)[0]);
    const digest = async () => {
      const out = [];
      for (const q of digestSql)
        out.push(Object.values((await dba.query(q)).rows[0])[0]);
      return out;
    };
    const dataBefore = await digest();
    summary.tables = dataBefore.length;
    summary.rows = Object.fromEntries(
      dataBefore.map((line) => {
        const [table, count] = line.split("|");
        return [table, Number(count)];
      }),
    );
    const count = async (sql) => Number((await dba.query(sql)).rows[0].n);
    summary.administrators = await count(
      `SELECT count(*) AS n FROM "User" WHERE "role" = 'ADMIN'`,
    );
    summary.legacyMfaCredentials = await count(
      `SELECT count(*) AS n FROM "AdminMfaCredential"`,
    );

    // ---- Prerequisites, roles and passwords of THIS COPY (never the main database).
    summary.stage = "prerequisites";
    await dba.query(sqlFile(o.projectDir, "main-db-prerequisites.sql"));
    await dba.query(sqlFile(o.projectDir, "finance-admin-role.sql"));
    const passwords = {};
    for (const role of ROLES) {
      passwords[role] = randomBytes(32).toString("hex");
      await dba.query(
        `ALTER ROLE ${role} PASSWORD '${passwords[role]}'`, // hex only
      );
    }
    const url = (role) => o.roleUrl(role, passwords[role]);

    // ---- Migrations with the project's Prisma CLI, as synyp_migrator (role synyp_owner).
    summary.stage = "migrate deploy";
    const prisma = spawnSync(
      process.execPath,
      [
        path.join(o.projectDir, "node_modules/prisma/build/index.js"),
        "migrate",
        "deploy",
      ],
      {
        cwd: o.projectDir,
        env: {
          ...process.env,
          ...o.prismaEnv,
          MIGRATION_DATABASE_URL: url("synyp_migrator"),
        },
        encoding: "utf8",
        windowsHide: true,
      },
    );
    const applying = [
      ...`${prisma.stdout}\n${prisma.stderr}`.matchAll(
        /Applying migration `([^`]+)`/g,
      ),
    ].map((m) => m[1]);
    summary.applied = applying;
    if (
      !check(
        "prisma migrate deploy",
        prisma.status === 0,
        `${applying.length} migrations applied`,
      )
    ) {
      // Prisma's own message names the failing migration and SQLSTATE; no secrets.
      log(
        `${prisma.stdout}\n${prisma.stderr}`
          .split("\n")
          .filter((l) =>
            /Error|error|P30|failed|Migration name|Database error/.test(l),
          )
          .slice(0, 20)
          .join("\n"),
      );
      throw new Error("migrate");
    }

    // ---- Grants as the schema owner, in that order.
    summary.stage = "grants";
    const migrator = await connect(url("synyp_migrator"));
    try {
      for (const file of ["runtime-grants.sql", "finance-admin-grants.sql"])
        await migrator.query(`BEGIN;\n${sqlFile(o.projectDir, file)}\nCOMMIT;`);
    } finally {
      await migrator.end();
    }

    // ---- Verification.
    summary.stage = "verification";
    const after = await applied();
    check(
      "All migrations of this build applied",
      after.length === required.length &&
        after.every((r, i) => r.ok && r.migration_name === required[i]),
      `${after.filter((r) => r.ok).length} of ${required.length}`,
    );
    const dataAfter = await digest();
    const changed = dataBefore
      .filter((line, i) => line !== dataAfter[i])
      .map((line) => line.split("|")[0]);
    check(
      "Original columns of every table unchanged",
      changed.length === 0,
      changed.length
        ? "changed: " + changed.join(", ")
        : `${dataBefore.length} tables`,
    );
    check(
      "pgcrypto in synyp_crypto, synyp_admin owned by synyp_owner",
      (await count(
        `SELECT count(*) AS n FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
         WHERE e.extname = 'pgcrypto' AND n.nspname = 'synyp_crypto'`,
      )) === 1 &&
        (await count(
          `SELECT count(*) AS n FROM pg_namespace WHERE nspname = 'synyp_admin'
           AND nspowner = 'synyp_owner'::regrole`,
        )) === 1,
    );
    check(
      "Week revision history passes the strict check",
      (await count(
        "SELECT count(*) AS n FROM synyp_admin.week_revision_violations()",
      )) === 0,
    );
    const runtime = await connect(url("synyp_runtime"));
    try {
      const denied = [
        `INSERT INTO "FinanceStatement"(id,"teacherId","billingMonth","amountTiyn","issuedBy") VALUES ('x','y','2099-01',0,'z')`,
        `UPDATE "ParentGroupRelationship" SET "weekStart" = '2000-01-01' WHERE false`,
        `UPDATE "User" SET "role" = 'ADMIN' WHERE false`,
        `UPDATE "Session" SET "mfaVerifiedAt" = now() WHERE false`,
        `SELECT * FROM synyp_admin.mfa_factor`,
        `SELECT synyp_admin.settle_credits('x')`,
        `SELECT synyp_admin.confirm_all('x','000000','{}'::jsonb)`,
        `INSERT INTO "TuitionReview"(id,"eventId","actorId",decision,reason) VALUES ('x','y','z','APPROVED','VERIFIED')`,
        `CREATE TABLE public.rehearsal_probe(id int)`,
        `SET ROLE synyp_owner`,
      ];
      const codes = [];
      for (const q of denied) codes.push(await attempt(runtime, q));
      check(
        "synyp_runtime is refused every administrative write",
        codes.every((c) => c === "42501"),
        codes.join(" "),
      );
      const allowed = [
        `SELECT count(*) FROM "User"`,
        `SELECT count(*) FROM "FinanceStatement"`,
        `SELECT "migration_name" FROM "_prisma_migrations"`,
      ];
      const ok = [];
      for (const q of allowed) ok.push(await attempt(runtime, q));
      check(
        "synyp_runtime reads what the application reads",
        ok.every((c) => c === "ok"),
        ok.join(" "),
      );
    } finally {
      await runtime.end();
    }
    const finance = await connect(url("synyp_finance_admin"));
    try {
      const denied = [
        `SELECT * FROM "User"`,
        `SELECT * FROM "Session"`,
        `SELECT * FROM synyp_admin.mfa_factor`,
        `UPDATE "TuitionEvent" SET "amountTiyn" = 0 WHERE false`,
        `INSERT INTO "FinanceStatement"(id,"teacherId","billingMonth","amountTiyn","issuedBy") VALUES ('x','y','2099-01',0,'z')`,
      ];
      const codes = [];
      for (const q of denied) codes.push(await attempt(finance, q));
      check(
        "synyp_finance_admin reads no accounts and writes nothing directly",
        codes.every((c) => c === "42501"),
        codes.join(" "),
      );
      const allowed = [
        "SELECT count(*) FROM synyp_admin.pending_review_requests()",
        "SELECT count(*) FROM synyp_admin.pending_statement_issue_requests()",
        `SELECT count(*) FROM "TuitionEvent"`,
      ];
      const ok = [];
      for (const q of allowed) ok.push(await attempt(finance, q));
      check(
        "synyp_finance_admin lists pending decisions and reads the ledger",
        ok.every((c) => c === "ok"),
        ok.join(" "),
      );
    } finally {
      await finance.end();
    }
    summary.administratorsWithFactor = await count(
      "SELECT count(*) AS n FROM synyp_admin.mfa_factor",
    );
    summary.stage = "done";
  } finally {
    await dba.end();
  }
  summary.passed = summary.checks.every((c) => c.ok);
  return summary;
}

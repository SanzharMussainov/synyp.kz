import pg from "pg";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
export async function setupRoles(env) {
  const url = new URL(env.DATABASE_URL);
  if (
    url.hostname !== "127.0.0.1" ||
    url.port !== "5434" ||
    url.pathname !== "/synyp_test" ||
    url.username !== "synyp_test"
  )
    throw Error("Expected isolated Docker synyp_test");
  const admin = new pg.Client({ connectionString: url.href });
  await admin.connect();
  const passwords = {};
  try {
    await admin.query("BEGIN");
    for (const role of [
      "synyp_owner",
      "synyp_migrator",
      "synyp_runtime",
      "synyp_finance_admin",
    ]) {
      if (
        !(await admin.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [role]))
          .rowCount
      )
        await admin.query("CREATE ROLE " + role);
      const pwd = randomBytes(32).toString("hex");
      passwords[role] = pwd;
      await admin.query(
        "ALTER ROLE " +
          role +
          " NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT " +
          (role === "synyp_owner" ? "NOLOGIN" : "LOGIN PASSWORD '" + pwd + "'"),
      );
    }
    await admin.query("GRANT synyp_owner TO synyp_migrator");
    await admin.query(
      "ALTER ROLE synyp_migrator IN DATABASE synyp_test SET role TO synyp_owner",
    );
    await admin.query(
      "ALTER DATABASE synyp_test OWNER TO synyp_owner; REVOKE ALL ON DATABASE synyp_test FROM PUBLIC; GRANT CONNECT ON DATABASE synyp_test TO synyp_migrator,synyp_runtime,synyp_finance_admin; ALTER SCHEMA public OWNER TO synyp_owner; REVOKE ALL ON SCHEMA public FROM PUBLIC",
    );
    // Adopt only objects of the isolated application schema from older owner-based test runs.
    await admin.query(`DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' LOOP EXECUTE format('ALTER TABLE public.%I OWNER TO synyp_owner',r.relname); END LOOP;
 FOR r IN SELECT typname FROM pg_type WHERE typnamespace='public'::regnamespace AND typtype='e' LOOP EXECUTE format('ALTER TYPE public.%I OWNER TO synyp_owner',r.typname); END LOOP;
 FOR r IN SELECT oid::regprocedure AS f FROM pg_proc WHERE pronamespace='public'::regnamespace LOOP EXECUTE format('ALTER FUNCTION %s OWNER TO synyp_owner',r.f); END LOOP;
 END $$`);
    await admin.query("COMMIT");
  } finally {
    await admin.end();
  }
  const conn = (role) => {
    const u = new URL(url);
    u.username = role;
    u.password = passwords[role];
    return u.href;
  };
  env.MIGRATION_DATABASE_URL = conn("synyp_migrator");
  const image = env.TEST_MIGRATOR_IMAGE;
  if (image && !/^synyp-migrator:[a-f0-9]{7,40}$/.test(image))
    throw Error("Expected a committed local migrator image");
  const migrationEnv = { ...env };
  if (image) {
    const dockerUrl = new URL(env.MIGRATION_DATABASE_URL);
    dockerUrl.hostname = "test-db";
    dockerUrl.port = "5432";
    migrationEnv.MIGRATION_DATABASE_URL = dockerUrl.href;
  }
  const migration = spawnSync(
    image ? "docker" : process.execPath,
    image
      ? [
          "run",
          "--rm",
          "--network",
          "toptap-dev_default",
          "--read-only",
          "--tmpfs",
          "/tmp",
          "-e",
          "MIGRATION_DATABASE_URL",
          image,
        ]
      : ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    { env: migrationEnv, stdio: "inherit", windowsHide: true },
  );
  if (migration.status !== 0) throw Error("Test migrations failed");
  const migrationClient = new pg.Client({
    connectionString: env.MIGRATION_DATABASE_URL,
  });
  await migrationClient.connect();
  try {
    await migrationClient.query(
      await readFile(
        new URL("../ops/postgres/runtime-grants.sql", import.meta.url),
        "utf8",
      ),
    );
    await migrationClient.query(
      await readFile(
        new URL("../ops/postgres/finance-admin-grants.sql", import.meta.url),
        "utf8",
      ),
    );
    // The synthetic test database runs without the launch promotion (migration 26), so
    // that commission tests check the regular tariff; tests/launch-promotion.test.ts
    // switches it on for its own cases.
    await migrationClient.query(
      "UPDATE synyp_admin.commission_promotion SET ends_at = '2000-01-01T00:00:00Z'",
    );
  } finally {
    await migrationClient.end();
  }
  env.FIXTURE_DATABASE_URL = url.href;
  env.DATABASE_URL = conn("synyp_runtime");
  env.MFA_ENCRYPTION_KEY = randomBytes(32).toString("hex");
  delete env.MIGRATION_DATABASE_URL;
  // The trusted financial path is returned, never put into env: whoever starts the
  // public application from this env must not receive it (scripts/preflight-runtime.ts).
  return { financeAdminUrl: conn("synyp_finance_admin") };
}

// Rehearses the whole path of a NEW production database on a throwaway container:
//   npm run db:rehearse-production
// 1. roles (ops/postgres/new-database-roles.sql, finance-admin-role.sql) as the DBA;
// 2. all migrations of the committed tree as synyp_migrator;
// 3. runtime-grants.sql and finance-admin-grants.sql as synyp_migrator, then
//    backup-reader.sql as the DBA;
// 4. a little synthetic data written by synyp_runtime;
// 5. an encrypted backup with ops/backup/create.sh as synyp_backup (throwaway GPG key);
// 6. a full restore with ops/backup/restore-full.sh into a second database;
// 7. checks: same manifest in both databases, all migrations applied, the roles of the
//    restored database refused and allowed exactly as on the source;
// 8. with SYNYP_OPERATOR_IMAGE, the operator image runs its tools against the restore.
// Never touches toptap_dev or synyp_test; the container lives in memory and is removed.
// Prints checks only, no passwords.
import { randomBytes } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { exportCommittedPrisma } from "./main-migration-apply.mjs";
import { requiredMigrations, roleChecks } from "./main-migration-rehearsal.mjs";

const root = process.cwd();
const name = `synyp-prod-rehearsal-${randomBytes(4).toString("hex")}`;
const docker = (args, input) =>
  execFileSync("docker", ["--context", "desktop-linux", ...args], {
    input,
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  }).toString();
const lf = (file) =>
  readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
const results = [];
const check = (label, ok, detail = "") => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ": " + detail : ""}`);
  if (!ok) throw new Error(label);
};
const freePort = () =>
  new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
// psql inside the container over the local socket (trust), as the given role.
const psql = (user, db, sql, extra = []) =>
  docker(
    [
      "exec",
      "-i",
      name,
      "psql",
      "-XAtq",
      "-v",
      "ON_ERROR_STOP=1",
      ...extra,
      "-U",
      user,
      "-d",
      db,
    ],
    sql,
  ).trim();

const secret = () => randomBytes(24).toString("hex");
const pw = {
  dba: secret(),
  migrator: secret(),
  runtime: secret(),
  finance: secret(),
  backup: secret(),
};
let started = false;
const exportDirs = [];
const scratch = mkdtempSync(path.join(os.tmpdir(), "synyp-prod-rehearsal-"));
try {
  const port = await freePort();
  docker([
    "run",
    "-d",
    "--rm",
    "--name",
    name,
    "-e",
    "POSTGRES_USER=synyp_dba",
    "-e",
    `POSTGRES_PASSWORD=${pw.dba}`,
    "-e",
    "POSTGRES_DB=synyp",
    "-p",
    `127.0.0.1:${port}:5432`,
    "--tmpfs",
    "/var/lib/postgresql/data",
    "postgres:17-bookworm",
  ]);
  started = true;
  docker([
    "exec",
    name,
    "bash",
    "-ec",
    "for i in $(seq 1 120); do pg_isready -q -h 127.0.0.1 -U synyp_dba -d synyp && exit 0; sleep 1; done; exit 1",
  ]);
  // The entrypoint restarts the server once after initialisation; wait for the final one.
  docker([
    "exec",
    name,
    "bash",
    "-ec",
    "sleep 3; for i in $(seq 1 60); do pg_isready -q -h 127.0.0.1 -U synyp_dba -d synyp && exit 0; sleep 1; done; exit 1",
  ]);
  const url = (user, password, db = "synyp") =>
    `postgresql://${user}:${password}@127.0.0.1:${port}/${db}`;

  // 1. Roles.
  psql("synyp_dba", "synyp", lf("ops/postgres/new-database-roles.sql"));
  psql("synyp_dba", "synyp", lf("ops/postgres/finance-admin-role.sql"));
  psql(
    "synyp_dba",
    "synyp",
    `ALTER ROLE synyp_migrator PASSWORD '${pw.migrator}';
ALTER ROLE synyp_runtime PASSWORD '${pw.runtime}';
ALTER ROLE synyp_finance_admin PASSWORD '${pw.finance}';`,
  );
  check("roles of a new database created", true);

  // 2. Migrations of the committed tree.
  // Inside the project, so prisma.config.ts resolves its packages from node_modules.
  const exportDir = path.join(root, ".docker-local", `${name}-prisma`);
  exportDirs.push(exportDir);
  exportCommittedPrisma(root, exportDir);
  const migrate = spawnSync(
    process.execPath,
    [
      path.join(root, "node_modules/prisma/build/index.js"),
      "migrate",
      "deploy",
      "--config",
      path.join(exportDir, "prisma.config.ts"),
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        MIGRATION_DATABASE_URL: url("synyp_migrator", pw.migrator),
      },
      encoding: "utf8",
      windowsHide: true,
    },
  );
  if (migrate.status !== 0)
    console.log(
      `${migrate.stdout}\n${migrate.stderr}`
        .split("\n")
        .filter((l) =>
          /Error|error|P30|failed|Migration name|Database error/.test(l),
        )
        .slice(0, 20)
        .join("\n"),
    );
  const required = requiredMigrations(root);
  const applied = psql(
    "synyp_dba",
    "synyp",
    `SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`,
  );
  check(
    "all migrations applied on a new database",
    migrate.status === 0 && Number(applied) === required.length,
    `${applied} of ${required.length}`,
  );

  check(
    "the launch promotion is over on a new database",
    psql(
      "synyp_dba",
      "synyp",
      "SELECT count(*) FROM synyp_admin.commission_promotion WHERE ends_at > now()",
    ) === "0",
  );

  // 3. Grants.
  for (const file of ["runtime-grants.sql", "finance-admin-grants.sql"])
    psql(
      "synyp_migrator",
      "synyp",
      lf(`ops/postgres/${file}`).replace(/^\\set ON_ERROR_STOP on\s*$/gm, ""),
      ["-1"],
    );
  psql("synyp_dba", "synyp", lf("ops/postgres/backup-reader.sql"), ["-1"]);
  psql(
    "synyp_dba",
    "synyp",
    `ALTER ROLE synyp_backup PASSWORD '${pw.backup}';`,
  );
  check("runtime, finance-admin and backup grants applied", true);

  // 4. A little synthetic data, written by the application role.
  const runtime = (sql) =>
    docker(
      [
        "exec",
        "-i",
        "-e",
        `PGPASSWORD=${pw.runtime}`,
        name,
        "psql",
        "-XAtq",
        "-v",
        "ON_ERROR_STOP=1",
        "-h",
        "127.0.0.1",
        "-U",
        "synyp_runtime",
        "-d",
        "synyp",
      ],
      sql,
    ).trim();
  runtime(`INSERT INTO "User" ("id","name","email","role","updatedAt")
VALUES (gen_random_uuid()::text, 'Синтетический родитель', 'rehearsal-parent@example.test', 'PARENT', now()),
       (gen_random_uuid()::text, 'Синтетический преподаватель', 'rehearsal-teacher@example.test', 'TEACHER', now());`);
  check("the application role writes synthetic data", true);

  // 5. Backup with the production script, as synyp_backup, with a throwaway key.
  const opsDir = path.join(scratch, "ops");
  for (const dir of ["backup", "postgres"])
    for (const file of readdirSync(path.join(root, "ops", dir)))
      docker(
        [
          "exec",
          "-i",
          name,
          "bash",
          "-ec",
          `mkdir -p /rehearsal/ops/${dir} && cat > /rehearsal/ops/${dir}/${file}`,
        ],
        lf(`ops/${dir}/${file}`),
      );
  void opsDir;
  const backup = docker([
    "exec",
    "-e",
    `PGPASSWORD=${pw.backup}`,
    name,
    "bash",
    "-ec",
    `export GNUPGHOME=/rehearsal/gnupg; mkdir -m 700 -p "$GNUPGHOME"
gpg --batch --quiet --passphrase '' --quick-gen-key rehearsal@example.test default default never 2>/dev/null
fp=$(gpg --batch --with-colons --list-keys rehearsal@example.test | awk -F: '/^fpr/ {print $10; exit}')
mkdir -p /rehearsal/avatars /rehearsal/archives && echo synthetic > /rehearsal/avatars/a.txt
PGHOST=127.0.0.1 PGUSER=synyp_backup PGDATABASE=synyp BACKUP_DIR=/rehearsal/archives \
BACKUP_RECIPIENT=$fp AVATAR_DIR=/rehearsal/avatars bash /rehearsal/ops/backup/create.sh`,
  ])
    .trim()
    .split("\n");
  check(
    "encrypted backup as synyp_backup (database and photos)",
    backup.length === 2 &&
      /\.dump\.gpg$/.test(backup[0]) &&
      /\.tar\.gpg$/.test(backup[1]),
    backup.join(", "),
  );

  // 6. Full restore into a new database, as the DBA.
  const restored = docker([
    "exec",
    "-e",
    `PGPASSWORD=${pw.dba}`,
    name,
    "bash",
    "-ec",
    `export GNUPGHOME=/rehearsal/gnupg
PGHOST=127.0.0.1 PGUSER=synyp_dba bash /rehearsal/ops/backup/restore-full.sh /rehearsal/archives/${backup[0]} synyp_restored`,
  ]).trim();
  const source = psql(
    "synyp_dba",
    "synyp",
    lf("ops/postgres/business-manifest.sql"),
  );
  check(
    "full restore: business manifest equals the source",
    restored === source && source.split("\n").length > 3,
    `${source.split("\n").length} tables`,
  );
  const tables = (db) =>
    psql("synyp_dba", db, lf("ops/postgres/all-table-manifest.sql"));
  check(
    "full restore: every public table equals the source",
    tables("synyp") === tables("synyp_restored"),
  );
  const adminCounts = (db) =>
    psql(
      "synyp_dba",
      db,
      `SELECT string_agg(format('%s=%s', c.relname, (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM synyp_admin.%I', c.relname), false, true, '')))[1]::text), ',' ORDER BY c.relname)
FROM pg_class c WHERE c.relnamespace = 'synyp_admin'::regnamespace AND c.relkind = 'r'`,
    );
  check(
    "full restore: synyp_admin tables equal the source",
    adminCounts("synyp") === adminCounts("synyp_restored"),
  );
  const restoredMigrations = psql(
    "synyp_dba",
    "synyp_restored",
    `SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`,
  );
  check(
    "full restore: migration journal complete",
    Number(restoredMigrations) === required.length,
    `${restoredMigrations} of ${required.length}`,
  );
  const owners = (db) =>
    psql(
      "synyp_dba",
      db,
      `SELECT string_agg(DISTINCT pg_get_userbyid(relowner), ',') FROM pg_class WHERE relnamespace IN ('public'::regnamespace, 'synyp_admin'::regnamespace) AND relkind IN ('r','v','S')`,
    );
  check(
    "full restore: objects owned by synyp_owner",
    owners("synyp_restored") === "synyp_owner",
    owners("synyp_restored"),
  );
  for (const c of await roleChecks(
    url("synyp_runtime", pw.runtime, "synyp_restored"),
    url("synyp_finance_admin", pw.finance, "synyp_restored"),
  ))
    check(`restored: ${c.name}`, c.ok, c.detail);
  // Optional: the operator image against the restored database (npm run
  // release:images builds it; pass its tag in SYNYP_OPERATOR_IMAGE).
  const operatorImage = process.env.SYNYP_OPERATOR_IMAGE;
  if (operatorImage) {
    const tool = (env, args) =>
      spawnSync(
        "docker",
        [
          "--context",
          "desktop-linux",
          "run",
          "--rm",
          "--add-host",
          "host.docker.internal:host-gateway",
          ...Object.entries(env).flatMap(([k, v]) => ["-e", `${k}=${v}`]),
          operatorImage,
          ...args,
        ],
        { encoding: "utf8" },
      );
    const inside = (user, password) =>
      `postgresql://${user}:${password}@host.docker.internal:${port}/synyp_restored`;
    const status = tool(
      { MIGRATION_DATABASE_URL: inside("synyp_migrator", pw.migrator) },
      [
        "scripts/admin-operator.ts",
        "status",
        "--email=rehearsal-teacher@example.test",
        "--confirm-database=synyp_restored",
      ],
    );
    check(
      "operator image: administrator tool works as synyp_migrator",
      status.status === 0 && /Роль TEACHER/.test(status.stdout),
      status.stdout.trim().split(/\r?\n/).at(-1),
    );
    const cleanup = tool(
      { DATABASE_URL: inside("synyp_runtime", pw.runtime) },
      ["scripts/retention.ts"],
    );
    check(
      "operator image: cleanup of expired records works as synyp_runtime",
      cleanup.status === 0 && /Удалены/.test(cleanup.stdout),
      cleanup.stdout.trim(),
    );
  }
  // The backup role reads, but writes nothing.
  const denied = spawnSync(
    "docker",
    [
      "--context",
      "desktop-linux",
      "exec",
      "-i",
      "-e",
      `PGPASSWORD=${pw.backup}`,
      name,
      "psql",
      "-XAtq",
      "-v",
      "ON_ERROR_STOP=1",
      "-h",
      "127.0.0.1",
      "-U",
      "synyp_backup",
      "-d",
      "synyp",
    ],
    {
      input: `DELETE FROM synyp_admin.commission_promotion;`,
      encoding: "utf8",
    },
  );
  check(
    "synyp_backup cannot write",
    denied.status !== 0 && /permission denied/.test(denied.stderr),
  );
  console.log(
    `PASS: новая production-БД, резервная копия и полное восстановление отрепетированы (${results.length} проверок).`,
  );
} catch (error) {
  console.error(
    `STOP: ${String(error?.message ?? error).replace(/postgres(?:ql)?:\/\/\S+/g, "<connection>")}`,
  );
  process.exitCode = 1;
} finally {
  if (started)
    try {
      docker(["rm", "-f", name]);
    } catch {}
  rmSync(scratch, { recursive: true, force: true });
  for (const dir of exportDirs) rmSync(dir, { recursive: true, force: true });
}

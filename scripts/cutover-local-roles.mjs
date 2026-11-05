import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { parse } from "dotenv";
import pg from "pg";

const name = "toptap-dev-db-1",
  db = "toptap_dev";
const env = { ...process.env };
const docker = (args, input) =>
  execFileSync("docker", ["--context", "desktop-linux", ...args], {
    env,
    input,
    stdio: ["pipe", "pipe", "pipe"],
  });
const sql = (q) =>
  docker(
    [
      "exec",
      "-i",
      name,
      "psql",
      "-XqAt",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      db,
      "-d",
      db,
    ],
    q,
  )
    .toString()
    .trim();
const local = readFileSync(".env.local", "utf8"),
  compose = readFileSync(".env.docker", "utf8");
const runtime = randomBytes(32).toString("hex"),
  migrator = randomBytes(32).toString("hex"),
  mfa = randomBytes(32).toString("hex");
const url = (role, pwd, port) =>
  "postgresql://" + role + ":" + pwd + "@127.0.0.1:" + port + "/" + db;
const config = [
  [
    ".env.local",
    local
      .replace(
        /^DATABASE_URL=[^\r\n]*/m,
        "DATABASE_URL=" + url("synyp_runtime", runtime, 5433),
      )
      .trimEnd() +
      "\nMFA_ENCRYPTION_KEY=" +
      mfa +
      "\n",
  ],
  [
    ".env.docker",
    compose.trimEnd() +
      "\nRUNTIME_DB_PASSWORD=" +
      runtime +
      "\nMFA_ENCRYPTION_KEY=" +
      mfa +
      "\n",
  ],
  [
    ".env.migrate.local",
    "MIGRATION_DATABASE_URL=" + url("synyp_migrator", migrator, 5433) + "\n",
  ],
];
let stage = "preflight";
try {
  if (
    process.argv[2] !== "--after-verified-rehearsal" ||
    !process.argv[3] ||
    !existsSync(process.argv[3])
  )
    throw Error();
  const info = JSON.parse(docker(["inspect", name]))[0];
  if (
    info.State.Status !== "exited" ||
    info.State.ExitCode !== 0 ||
    !info.Mounts.some(
      (m) =>
        m.Name === "toptap-dev_postgres_data" &&
        m.Destination === "/var/lib/postgresql/data",
    ) ||
    JSON.parse(docker(["inspect", "toptap-dev-app-1"]))[0].State.Running
  )
    throw Error();
  if (
    existsSync(".env.migrate.local") ||
    parse(local).MFA_ENCRYPTION_KEY ||
    parse(compose).MFA_ENCRYPTION_KEY ||
    !/^DATABASE_URL=/m.test(local)
  )
    throw Error();
  docker(["start", name]);
  docker([
    "exec",
    name,
    "bash",
    "-ec",
    "for i in {1..50}; do pg_isready -q && exit 0; sleep 1; done; exit 1",
  ]);
  if (
    sql("select count(*) from pg_roles where rolname like 'synyp_%'") !== "0" ||
    sql('select count(*) from "AdminMfaCredential"') !== "0" ||
    sql(
      "select count(*) from pg_stat_activity where backend_type='client backend' and pid<>pg_backend_pid()",
    ) !== "0"
  )
    throw Error();
  const original = sql(readFileSync("ops/postgres/original-columns.sql"));
  const before = sql(original);
  for (const [file, value] of config) {
    for (const p of [file, file + ".cutover"])
      execFileSync("git", ["check-ignore", "-q", p]);
    writeFileSync(file + ".cutover", value, { flag: "wx" });
  }
  stage = "role creation and adoption";
  for (const file of ["new-database-roles.sql", "adopt-existing.sql"])
    sql(readFileSync("ops/postgres/" + file));
  for (const [role, pwd] of [
    ["synyp_migrator", migrator],
    ["synyp_runtime", runtime],
  ])
    docker(
      [
        "exec",
        "-i",
        name,
        "psql",
        "-Xq",
        "-v",
        "ON_ERROR_STOP=1",
        "-U",
        db,
        "-d",
        db,
        "-c",
        "\\password " + role,
      ],
      pwd + "\n" + pwd + "\n",
    );
  stage = "approved phase 9 image migrations";
  env.MIGRATION_DATABASE_URL = url("synyp_migrator", migrator, 5432);
  docker([
    "run",
    "--rm",
    "--network",
    "container:" + name,
    "--read-only",
    "--tmpfs",
    "/tmp",
    "-e",
    "MIGRATION_DATABASE_URL",
    "synyp-migrator:phase9",
  ]);
  stage = "grants as migrator";
  env.PGPASSWORD = migrator;
  docker(
    [
      "exec",
      "-i",
      "-e",
      "PGPASSWORD",
      name,
      "psql",
      "-Xq",
      "-1",
      "-v",
      "ON_ERROR_STOP=1",
      "-h",
      "127.0.0.1",
      "-U",
      "synyp_migrator",
      "-d",
      db,
    ],
    readFileSync("ops/postgres/runtime-grants.sql"),
  );
  if (before !== sql(original)) throw Error();
  for (const [file] of config) renameSync(file + ".cutover", file);
  stage = "runtime verification";
  const c = new pg.Client({
    connectionString: url("synyp_runtime", runtime, 5433),
  });
  await c.connect();
  try {
    for (const q of [
      'UPDATE "FinanceStatement" SET "amountTiyn"=0 WHERE false',
      'DELETE FROM "FinanceStatement" WHERE false',
      'TRUNCATE "FinanceStatement"',
      "CREATE TABLE public.role_probe(id int)",
      'ALTER TABLE "FinanceStatement" DISABLE TRIGGER USER',
      "SET ROLE synyp_owner",
    ]) {
      await c.query("BEGIN");
      let denied = false;
      try {
        await c.query(q);
      } catch (e) {
        denied = e.code === "42501";
      } finally {
        await c.query("ROLLBACK");
      }
      if (!denied) throw Error();
    }
  } finally {
    await c.end();
  }
  console.log(
    "PASS roles, migration login, all original rows, six runtime denials; migrations:",
    sql(
      'select count(*) from "_prisma_migrations" where finished_at is not null',
    ),
  );
} catch {
  console.error(
    "STOP during",
    stage,
    "; retain staged private configs and verified backup.",
  );
  process.exitCode = 1;
}

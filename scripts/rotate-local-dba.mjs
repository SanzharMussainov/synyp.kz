import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { parse } from "dotenv";
import pg from "pg";

// Only run immediately after the backup/restore rehearsal for this stopped cluster.
const backupId = process.argv[2];
if (
  !/^[0-9a-f-]{36}$/.test(backupId) ||
  !existsSync(
    join(
      process.env.LOCALAPPDATA,
      "Synyp",
      "recovery",
      backupId + ".dump.dpapi",
    ),
  )
)
  throw Error("Verified backup required");
const docker = (args, input) =>
  execFileSync("docker", ["--context", "desktop-linux", ...args], {
    input,
    stdio: ["pipe", "pipe", "pipe"],
  });
const name = "toptap-dev-db-1",
  role = "toptap_dev";
const envFile = ".env.docker",
  original = readFileSync(envFile, "utf8");
const local = readFileSync(".env.local", "utf8");
const old = parse(original).POSTGRES_PASSWORD;
const next = randomBytes(48).toString("base64url");
const url = new URL(parse(local).DATABASE_URL);
const connect = async (password) => {
  const c = new pg.Client({
    host: "127.0.0.1",
    port: 5433,
    user: role,
    database: role,
    password,
    connectionTimeoutMillis: 3000,
    application_name: "local-rotation",
  });
  try {
    await c.connect();
    return c;
  } catch (e) {
    await c.end().catch(() => {});
    throw e;
  }
};
const refused = async (password) => {
  try {
    const c = await connect(password);
    await c.end();
  } catch (e) {
    if (e.code === "28P01") return;
    throw e;
  }
  throw Error("Unexpected password acceptance");
};
let started = false,
  stage = "preflight";
try {
  const info = JSON.parse(docker(["inspect", name]))[0];
  const port = info.HostConfig.PortBindings["5432/tcp"];
  if (
    info.State.Status !== "exited" ||
    info.State.ExitCode !== 0 ||
    !info.Mounts.some(
      (m) =>
        m.Name === "toptap-dev_postgres_data" &&
        m.Destination === "/var/lib/postgresql/data",
    ) ||
    port.length !== 1 ||
    port[0].HostIp !== "127.0.0.1" ||
    port[0].HostPort !== "5433" ||
    decodeURIComponent(url.password) !== old ||
    url.username !== role ||
    !old ||
    !/^POSTGRES_PASSWORD=.*$/m.test(original) ||
    !/^DATABASE_URL=.*$/m.test(local)
  )
    throw Error();
  for (const file of [
    ".env.local",
    ".env.docker",
    ".env.docker.rotation",
    ".env.local.rotation",
  ])
    execFileSync("git", ["check-ignore", "-q", file]);
  docker(["start", name]);
  started = true;
  docker([
    "exec",
    name,
    "bash",
    "-ec",
    "for i in {1..50}; do pg_isready -q && exit 0; sleep 1; done; exit 1",
  ]);
  stage = "verify existing credential, sessions and password authentication";
  const c = await connect(old);
  const rows = (
    await c.query(
      "select current_user=current_database() and current_user='toptap_dev' and inet_client_addr() is not null and not pg_is_in_recovery() and not exists(select from pg_stat_activity where backend_type='client backend' and pid<>pg_backend_pid()) as ok",
    )
  ).rows;
  await c.end();
  if (!rows[0].ok) throw Error();
  await refused(randomBytes(40).toString("hex"));
  const manifest = () =>
    docker(
      ["exec", "-i", name, "psql", "-XqAt", "-U", role, "-d", role],
      readFileSync("ops/postgres/business-manifest.sql"),
    );
  const before = manifest();
  stage = "stage private credential files";
  writeFileSync(
    ".env.docker.rotation",
    original.replace(
      /^POSTGRES_PASSWORD=[^\r\n]*/m,
      "POSTGRES_PASSWORD=" + next,
    ),
    { flag: "wx" },
  );
  url.username = "synyp_runtime";
  url.password = "";
  writeFileSync(
    ".env.local.rotation",
    local.replace(/^DATABASE_URL=[^\r\n]*/m, "DATABASE_URL=" + url.href),
    { flag: "wx" },
  );
  stage = "rotate using psql protected password input";
  docker(
    [
      "exec",
      "-i",
      "-e",
      "PGOPTIONS=-c log_statement=none -c log_duration=off -c log_min_duration_statement=-1",
      name,
      "psql",
      "-Xq",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      role,
      "-d",
      role,
      "-c",
      "\\password toptap_dev",
    ],
    next + "\n" + next + "\n",
  );
  stage = "fresh TCP credential checks";
  const verified = await connect(next);
  await verified.end();
  await refused(old);
  renameSync(".env.docker.rotation", envFile);
  renameSync(".env.local.rotation", ".env.local");
  if (!before.equals(manifest())) throw Error();
  console.log(
    "PASS new password accepted; old and random passwords refused (28P01); manifest unchanged.",
  );
} catch {
  console.error(
    "STOP at",
    stage,
    ". Preserve any ignored .rotation files for recovery.",
  );
  process.exitCode = 1;
} finally {
  if (started) docker(["stop", name]);
}

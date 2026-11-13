// Rehearsal of moving the main local database toptap_dev to this build, on a COPY.
// Windows + Docker Desktop, from the project folder:
//   npm run db:rehearse-main
// toptap_dev, its container toptap-dev-db-1 and its volume are only READ: the volume is
// mounted read-only into a new temporary container, copied into memory (tmpfs) and the
// copy is migrated, checked and removed. No password of the main database is used or
// changed: the copy gets its own random passwords that exist only in this process.
// Output: checks, migration names, row counts and SQLSTATEs; nothing personal or secret.
// The summary is also written to .docker-local/main-migration-rehearsal.json.
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { rehearse } from "./main-migration-rehearsal.mjs";

const docker = (args, input) =>
  execFileSync("docker", ["--context", "desktop-linux", ...args], {
    input,
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
const redact = (text) =>
  String(text).replace(/postgres(?:ql)?:\/\/\S+/g, "<connection>");
const name = "synyp-rehearsal-" + randomUUID().slice(0, 8);
let stage = "Docker preflight",
  started = false,
  exitCode = 1;
try {
  const endpoint = docker([
    "context",
    "inspect",
    "desktop-linux",
    "--format",
    "{{.Endpoints.docker.Host}}",
  ])
    .toString()
    .trim();
  if (endpoint !== "npipe:////./pipe/dockerDesktopLinuxEngine")
    throw new Error("Expected the local Docker Desktop engine");
  const info = JSON.parse(docker(["inspect", "toptap-dev-db-1"]))[0];
  const volume = "toptap-dev_postgres_data";
  if (info.State.Running)
    throw new Error(
      "toptap-dev-db-1 is running; the rehearsal copies a stopped volume only",
    );
  if (
    !info.Mounts.some(
      (m) => m.Name === volume && m.Destination === "/var/lib/postgresql/data",
    )
  )
    throw new Error("Unexpected volume of toptap-dev-db-1");
  const env = Object.fromEntries(
    info.Config.Env.map((e) => [
      e.slice(0, e.indexOf("=")),
      e.slice(e.indexOf("=") + 1),
    ]),
  );
  const user = env.POSTGRES_USER,
    database = env.POSTGRES_DB || user;
  if (
    !/^[a-z_][a-z0-9_]*$/.test(user ?? "") ||
    !/^[a-z_][a-z0-9_]*$/.test(database ?? "")
  )
    throw new Error("Unexpected database user or name");
  console.log(
    `Источник: том ${volume} (только чтение), контейнер в состоянии ${info.State.Status}, код ${info.State.ExitCode}. Копия: ${name}.`,
  );

  stage = "read-only copy into memory";
  // Our own pg_hba.conf in the copy: trust only on the container's socket, passwords
  // over TCP. The copy is published on a random port of 127.0.0.1 only.
  docker([
    "run",
    "-d",
    "--name",
    name,
    "--tmpfs",
    "/var/lib/postgresql/data",
    "-p",
    "127.0.0.1::5432",
    "--mount",
    `type=volume,src=${volume},dst=/offline,readonly`,
    "--entrypoint",
    "bash",
    info.Image,
    "-ec",
    'cp -a /offline/. /var/lib/postgresql/data/; printf "local all all trust\\nhost all all 0.0.0.0/0 scram-sha-256\\n" > /var/lib/postgresql/data/pg_hba.conf; chown postgres:postgres /var/lib/postgresql/data/pg_hba.conf; exec docker-entrypoint.sh postgres -c listen_addresses=* -c password_encryption=scram-sha-256',
  ]);
  started = true;
  docker([
    "exec",
    name,
    "bash",
    "-ec",
    'for i in $(seq 1 180); do pg_isready -q -U "$1" -d "$2" && psql -XqAt -U "$1" -d "$2" -c "select 1" >/dev/null 2>&1 && exit 0; sleep 1; done; exit 1',
    "wait",
    user,
    database,
  ]);

  stage = "credentials of the copy";
  const password = randomBytes(32).toString("hex");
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
      user,
      "-d",
      database,
    ],
    `ALTER ROLE "${user}" PASSWORD '${password}';\n`,
  );
  const port = docker(["port", name, "5432/tcp"])
    .toString()
    .trim()
    .split("\n")[0]
    .split(":")
    .pop();
  if (!/^\d+$/.test(port) || port === "5433")
    throw new Error("Unexpected port of the copy");
  const url = (role, pwd) =>
    `postgresql://${role}:${pwd}@127.0.0.1:${port}/${database}`;

  stage = "rehearsal";
  const summary = await rehearse({
    dbaUrl: url(user, password),
    roleUrl: url,
    projectDir: process.cwd(),
  });
  mkdirSync(".docker-local", { recursive: true });
  writeFileSync(
    ".docker-local/main-migration-rehearsal.json",
    JSON.stringify({ at: new Date().toISOString(), ...summary }, null, 2),
  );
  console.log(
    summary.passed
      ? `PASS: репетиция пройдена (${summary.migrationsBefore} → ${summary.migrationsBefore + summary.applied.length} миграций). toptap_dev не изменялась.`
      : "FAIL: см. проверки выше. toptap_dev не изменялась.",
  );
  console.log(
    `Администраторов: ${summary.administrators}; со вторым фактором после миграции: ${summary.administratorsWithFactor} (нужна настройка через npm run admin:operator).`,
  );
  exitCode = summary.passed ? 0 : 1;
} catch (error) {
  console.error(`STOP during ${stage}: ${redact(error?.message ?? error)}`);
} finally {
  if (started)
    try {
      docker(["rm", "-f", name]);
      console.log(`Копия ${name} удалена.`);
    } catch {
      console.error(
        `Удалите временный контейнер вручную: docker rm -f ${name}`,
      );
    }
}
process.exit(exitCode);

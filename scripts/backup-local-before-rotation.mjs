// Windows CurrentUser DPAPI. No password, dump, or business row goes to stdout.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const docker = (args, input) =>
  execFileSync("docker", ["--context", "desktop-linux", ...args], {
    input,
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 128 * 1024 * 1024,
  });
function dpapi(method, bytes) {
  const script =
    "Add-Type -AssemblyName System.Security; $ErrorActionPreference='Stop';" +
    "$b=[Convert]::FromBase64String([Console]::In.ReadToEnd());" +
    `[Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${method}($b,$null,'CurrentUser')))`;
  return Buffer.from(
    execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      {
        input: bytes.toString("base64"),
        stdio: ["pipe", "pipe", "pipe"],
        maxBuffer: 128 * 1024 * 1024,
      },
    ).toString(),
    "base64",
  );
}
const id = randomUUID();
const containers = [];
let stage = "local Docker preflight";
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
  if (endpoint !== "npipe:////./pipe/dockerDesktopLinuxEngine") throw Error();
  const info = JSON.parse(docker(["inspect", "toptap-dev-db-1"]))[0];
  const volume = "toptap-dev_postgres_data";
  if (
    info.State.Status !== "exited" ||
    info.State.ExitCode !== 0 ||
    !info.Mounts.some(
      (m) => m.Name === volume && m.Destination === "/var/lib/postgresql/data",
    )
  )
    throw Error();
  const source = "synyp-copy-" + id,
    target = "synyp-restore-" + id;
  const exec = (name, args, input) =>
    docker(["exec", "-i", name, ...args], input);
  const common = ["--network", "none", "--tmpfs", "/var/lib/postgresql/data"];
  stage = "read-only source clone";
  docker([
    "run",
    "-d",
    "--name",
    source,
    ...common,
    "--mount",
    `type=volume,src=${volume},dst=/offline,readonly`,
    "--entrypoint",
    "bash",
    info.Image,
    "-ec",
    "cp -a /offline/. /var/lib/postgresql/data/; exec docker-entrypoint.sh postgres",
  ]);
  containers.push(source);
  stage = "isolated restore cluster";
  docker([
    "run",
    "-d",
    "--name",
    target,
    ...common,
    "-e",
    "POSTGRES_HOST_AUTH_METHOD=trust",
    info.Image,
  ]);
  containers.push(target);
  for (const [name, user] of [
    [source, "toptap_dev"],
    [target, "postgres"],
  ]) {
    exec(name, [
      "bash",
      "-ec",
      'for i in {1..100}; do psql -U "$1" -d postgres -Atqc "select 1" >/dev/null 2>&1 && break; sleep 1; done; sleep 2; pg_isready -U "$1"',
      "wait",
      user,
    ]);
  }
  stage = "persistent encrypted backup";
  const dir = join(process.env.LOCALAPPDATA, "Synyp", "recovery");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, id + ".dump.dpapi");
  const dump = exec(source, [
    "pg_dump",
    "-Fc",
    "-U",
    "toptap_dev",
    "-d",
    "toptap_dev",
  ]);
  writeFileSync(path, dpapi("Protect", dump), { flag: "wx" });
  stage = "restore from persisted backup";
  exec(target, ["createdb", "-U", "postgres", "rotation_check"]);
  exec(
    target,
    [
      "pg_restore",
      "--exit-on-error",
      "--no-owner",
      "--no-privileges",
      "-U",
      "postgres",
      "-d",
      "rotation_check",
    ],
    dpapi("Unprotect", readFileSync(path)),
  );
  const manifest = readFileSync("ops/postgres/all-table-manifest.sql");
  const digest = (name, user, db) =>
    exec(name, ["psql", "-XqAt", "-U", user, "-d", db], manifest);
  const before = digest(source, "toptap_dev", "toptap_dev");
  if (!before.equals(digest(target, "postgres", "rotation_check")))
    throw Error();
  console.log("PASS restore and business manifest", id);
  console.log(before.toString().replace(/\|[0-9a-f]{64}/g, ""));
} catch {
  console.error("FAILED at", stage);
  process.exitCode = 1;
} finally {
  for (const name of containers) docker(["rm", "-f", name]);
}

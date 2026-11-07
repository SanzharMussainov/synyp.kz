// Read-only stopped source volume; recovery is performed only on a disposable copy.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dpapi } from "./local-dpapi.mjs";
const id = randomUUID(),
  created = [];
const docker = (args, input) =>
  execFileSync("docker", ["--context", "desktop-linux", ...args], {
    input,
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 256 * 1024 * 1024,
    timeout: 180000,
    windowsHide: true,
  });
const run = (name, args, input) => docker(["exec", "-i", name, ...args], input);
const sql = (name, user, db, input) =>
  run(
    name,
    ["psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", db],
    input,
  );
let stage = "read-only preflight";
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
    !info.Mounts.some(
      (m) => m.Name === volume && m.Destination === "/var/lib/postgresql/data",
    )
  )
    throw Error();
  const fingerprint = () =>
    docker([
      "run",
      "--rm",
      "--network",
      "none",
      "--mount",
      `type=volume,src=${volume},dst=/offline,readonly`,
      "--entrypoint",
      "bash",
      info.Image,
      "-ec",
      "find /offline -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum",
    ])
      .toString()
      .trim()
      .split(" ")[0];
  const physicalBefore = fingerprint();
  const source = "synyp-avatar-copy-" + id,
    target = "synyp-avatar-verify-" + id;
  stage = "isolated WAL recovery";
  docker([
    "run",
    "-d",
    "--name",
    source,
    "--network",
    "none",
    "--tmpfs",
    "/var/lib/postgresql/data",
    "--mount",
    `type=volume,src=${volume},dst=/offline,readonly`,
    "--entrypoint",
    "bash",
    info.Image,
    "-ec",
    "cp -a /offline/. /var/lib/postgresql/data/; rm -f /var/lib/postgresql/data/postmaster.pid; exec docker-entrypoint.sh postgres",
  ]);
  created.push(source);
  docker([
    "run",
    "-d",
    "--name",
    target,
    "--network",
    "none",
    "--tmpfs",
    "/var/lib/postgresql/data",
    "-e",
    "POSTGRES_HOST_AUTH_METHOD=trust",
    info.Image,
  ]);
  created.push(target);
  for (const [name, user] of [
    [source, "toptap_dev"],
    [target, "postgres"],
  ]) {
    let ready = false;
    for (let i = 0; i < 90; i++) {
      try {
        sql(name, user, "postgres", "SELECT 1");
        ready = true;
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    if (!ready) throw Error();
  }
  stage = "encrypted archive";
  const root = join(process.env.LOCALAPPDATA, "Synyp", "recovery");
  mkdirSync(root, { recursive: true });
  const backup = join(root, id + ".dump.dpapi");
  const dump = run(source, [
    "pg_dump",
    "-Fc",
    "-U",
    "toptap_dev",
    "-d",
    "toptap_dev",
  ]);
  writeFileSync(backup, dpapi("Protect", dump), { flag: "wx" });
  const configuration = join(root, id + ".configuration.dpapi");
  writeFileSync(
    configuration,
    dpapi(
      "Protect",
      Buffer.from(
        JSON.stringify(
          Object.fromEntries(
            [".env.local", ".env.migrate.local", ".env.docker"].map((file) => [
              file,
              readFileSync(file, "utf8"),
            ]),
          ),
        ),
      ),
    ),
    { flag: "wx" },
  );
  stage = "restore persisted ciphertext";
  run(target, ["createdb", "-U", "postgres", "avatar_restore"]);
  run(
    target,
    [
      "pg_restore",
      "--exit-on-error",
      "--no-owner",
      "--no-privileges",
      "-U",
      "postgres",
      "-d",
      "avatar_restore",
    ],
    dpapi("Unprotect", readFileSync(backup)),
  );
  const manifest = readFileSync("ops/postgres/all-table-manifest.sql");
  const before = sql(source, "toptap_dev", "toptap_dev", manifest);
  const restored = sql(target, "postgres", "avatar_restore", manifest);
  if (!before.equals(restored)) throw Error();
  if (
    !dpapi("Unprotect", readFileSync(configuration)).equals(
      Buffer.from(
        JSON.stringify(
          Object.fromEntries(
            [".env.local", ".env.migrate.local", ".env.docker"].map((file) => [
              file,
              readFileSync(file, "utf8"),
            ]),
          ),
        ),
      ),
    )
  )
    throw Error();
  stage = "source unchanged";
  const physicalAfter = fingerprint();
  if (physicalAfter !== physicalBefore) throw Error();
  const report = {
    id,
    backup,
    configuration,
    sourceState: info.State.Status,
    sourceExitCode: info.State.ExitCode,
    sourceVolumeUnchanged: true,
    sourceVolumeHash: physicalBefore,
    manifest: before.toString().trim().split("\n"),
    restore: "PASS",
  };
  writeFileSync(
    ".docker-local/avatar-source-backup.json",
    JSON.stringify(report, null, 2),
  );
  console.log(
    JSON.stringify({
      ...report,
      manifest: report.manifest.map((line) =>
        line.split("|").slice(0, 2).join(":"),
      ),
    }),
  );
} catch {
  console.error("FAILED at " + stage);
  process.exitCode = 1;
} finally {
  for (const name of created.reverse()) docker(["rm", "-f", name]);
}

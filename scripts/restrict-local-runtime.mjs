import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parse } from "dotenv";
import pg from "pg";
const source = "toptap-dev-db-1",
  clone = "synyp-hba-" + randomUUID();
const docker = (args, input) =>
  execFileSync("docker", ["--context", "desktop-linux", ...args], {
    input,
    stdio: ["pipe", "pipe", "pipe"],
  });
const exec = (n, args, input) => docker(["exec", "-i", n, ...args], input);
const query = (n, q) =>
  exec(
    n,
    [
      "psql",
      "-XqAt",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "toptap_dev",
      "-d",
      "toptap_dev",
    ],
    q,
  )
    .toString()
    .trim();
const rules =
  [
    "local toptap_dev synyp_runtime scram-sha-256",
    "local all synyp_runtime reject",
    "host toptap_dev synyp_runtime all scram-sha-256",
    "host all synyp_runtime all reject",
  ].join("\n") + "\n";
const base = new URL(parse(readFileSync(".env.local")).DATABASE_URL);
async function verify(n, port) {
  for (const db of ["toptap_dev", "postgres", "template1"]) {
    const u = new URL(base);
    u.port = port;
    u.pathname = "/" + db;
    const c = new pg.Client({ connectionString: u.href });
    let rejected = false;
    try {
      await c.connect();
      await c.query("SELECT 1");
    } catch (e) {
      if (e.code !== "28000" || !e.message.includes("rejects connection"))
        throw e;
      rejected = true;
    } finally {
      await c.end();
    }
    if (rejected !== (db !== "toptap_dev")) throw Error("Wrong TCP access");
  }
  if (
    query(
      n,
      "select count(*) from pg_hba_file_rules where error is not null",
    ) !== "0"
  )
    throw Error("Invalid HBA");
}
async function install(n, port) {
  const path = query(n, "show hba_file");
  if (path !== "/var/lib/postgresql/data/pg_hba.conf")
    throw Error("Unexpected HBA path");
  const orig = exec(n, ["cat", path]);
  if (orig.includes("synyp_runtime")) throw Error("Existing role rules");
  const write = (bytes) =>
    exec(
      n,
      [
        "bash",
        "-ec",
        'p=/var/lib/postgresql/data/pg_hba.conf; t=$(mktemp "${p}.XXXXXX"); cat > "$t"; chown --reference="$p" "$t"; chmod --reference="$p" "$t"; mv -f -- "$t" "$p"',
      ],
      bytes,
    );
  const reload = async () => {
    if (query(n, "select pg_reload_conf()") !== "t") throw Error();
    await new Promise((r) => setTimeout(r, 500));
  };
  try {
    write(Buffer.concat([Buffer.from(rules), orig]));
    await reload();
    await verify(n, port);
  } catch (e) {
    write(orig);
    await reload();
    throw e;
  }
}
let stopped = false,
  created = false,
  stage = "preflight";
try {
  const info = JSON.parse(docker(["inspect", source]))[0];
  if (
    !info.State.Running ||
    !info.Mounts.some(
      (m) =>
        m.Name === "toptap-dev_postgres_data" &&
        m.Destination === "/var/lib/postgresql/data",
    ) ||
    base.username !== "synyp_runtime" ||
    base.hostname !== "127.0.0.1" ||
    base.port !== "5433" ||
    query(
      source,
      "select count(*) from pg_stat_activity where backend_type='client backend' and pid<>pg_backend_pid()",
    ) !== "0"
  )
    throw Error();
  stage = "stopped read-only clone";
  docker(["stop", source]);
  stopped = true;
  docker([
    "run",
    "-d",
    "--name",
    clone,
    "--tmpfs",
    "/var/lib/postgresql/data",
    "-p",
    "127.0.0.1::5432",
    "--mount",
    "type=volume,src=toptap-dev_postgres_data,dst=/offline,readonly",
    "--entrypoint",
    "bash",
    info.Image,
    "-ec",
    "cp -a /offline/. /var/lib/postgresql/data/; exec docker-entrypoint.sh postgres",
  ]);
  created = true;
  const ready = (n) =>
    exec(n, [
      "bash",
      "-ec",
      "for i in {1..60}; do pg_isready -q && exit 0; sleep 1; done; exit 1",
    ]);
  ready(clone);
  const port = docker(["port", clone, "5432/tcp"])
    .toString()
    .trim()
    .match(/^127\.0\.0\.1:(\d+)$/)[1];
  stage = "clone HBA verification";
  await install(clone, port);
  console.log("PASS clone role-specific HBA");
  docker(["start", source]);
  stopped = false;
  ready(source);
  stage = "local HBA verification";
  await install(source, "5433");
  console.log(
    "PASS actual runtime connects only to toptap_dev; postgres and template1 rejected",
  );
} catch {
  console.log("FAIL at", stage);
  process.exitCode = 1;
} finally {
  if (created) docker(["rm", "-f", clone]);
  if (stopped) docker(["start", source]);
}

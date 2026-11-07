// Local Docker Desktop rehearsal. No remote DB URL, no writes to source volumes.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
const synthetic = process.argv[2] === "--synthetic";
const archived = process.argv[2] === "--archived-local-copy";
if (!archived && !synthetic && process.argv[2] !== "--stopped-local-copy")
  throw Error("Select an explicit rehearsal source");
const tag = randomBytes(5).toString("hex"),
  target = "synyp-restore-" + tag,
  clone = "synyp-offline-" + tag;
const source = synthetic ? "toptap-dev-test-db-1" : clone,
  sourceUser = synthetic ? "synyp_test" : "toptap_dev",
  sourceDb = sourceUser;
const dbname = "synyp_restore_" + tag;
const env = {
  ...process.env,
  POSTGRES_PASSWORD: randomBytes(32).toString("hex"),
};
function docker(args, input) {
  return execFileSync("docker", args, {
    env,
    input,
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 256 * 1024 * 1024,
  });
}
const run = (name, args, input) => docker(["exec", "-i", name, ...args], input);
const sql = (name, user, database, query) =>
  run(
    name,
    ["psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", database],
    query,
  )
    .toString()
    .trim();
async function ready(name, user, database) {
  for (let i = 0; i < 90; i++) {
    try {
      if (sql(name, user, database, "SELECT 1") === "1") return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw Error("Isolated PostgreSQL not ready");
}
const manifest = readFileSync("ops/postgres/business-manifest.sql");
const created = [];
let stage = "preflight";
try {
  if (archived) {
    stage = "isolated restore of Windows CurrentUser archive";
    const file = process.argv[3];
    if (!file || !file.endsWith(".dump.dpapi"))
      throw Error("DPAPI backup required");
    docker([
      "run",
      "-d",
      "--name",
      clone,
      "--network",
      "none",
      "--tmpfs",
      "/var/lib/postgresql/data",
      "-e",
      "POSTGRES_USER=toptap_dev",
      "-e",
      "POSTGRES_PASSWORD",
      "postgres:17-bookworm",
    ]);
    created.push(clone);
    await ready(clone, sourceUser, sourceDb);
    const base64 = execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;$b=[Convert]::FromBase64String([Console]::In.ReadToEnd());[Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser')))",
      ],
      {
        input: readFileSync(file).toString("base64"),
        stdio: "pipe",
        maxBuffer: 256 * 1024 * 1024,
      },
    );
    run(
      clone,
      [
        "pg_restore",
        "--exit-on-error",
        "--no-owner",
        "--no-privileges",
        "-U",
        sourceUser,
        "-d",
        sourceDb,
      ],
      Buffer.from(base64.toString(), "base64"),
    );
  } else if (!synthetic) {
    const info = JSON.parse(docker(["inspect", "toptap-dev-db-1"]))[0];
    const volume = info.Mounts.find(
      (m) =>
        m.Destination === "/var/lib/postgresql/data" && m.Type === "volume",
    )?.Name;
    if (
      info.State.Status !== "exited" ||
      info.State.ExitCode !== 0 ||
      volume !== "toptap-dev_postgres_data"
    )
      throw Error("Expected clean stopped local source");
    docker([
      "run",
      "-d",
      "--name",
      clone,
      "--network",
      "none",
      "--tmpfs",
      "/var/lib/postgresql/data",
      "--mount",
      "type=volume,src=" + volume + ",dst=/offline,readonly",
      "--entrypoint",
      "bash",
      info.Image,
      "-ec",
      "cp -a /offline/. /var/lib/postgresql/data/; exec docker-entrypoint.sh postgres",
    ]);
    created.push(clone);
  }
  await ready(source, sourceUser, sourceDb);
  stage = "create isolated restore cluster";
  docker([
    "run",
    "-d",
    "--name",
    target,
    "--tmpfs",
    "/var/lib/postgresql/data",
    "--tmpfs",
    "/rehearsal:mode=0700",
    "-e",
    "POSTGRES_PASSWORD",
    "-p",
    "127.0.0.1::5432",
    "postgres:17-bookworm",
  ]);
  created.push(target);
  await ready(target, "postgres", "postgres");
  const pg = (s) => sql(target, "postgres", dbname, s);
  sql(target, "postgres", "postgres", 'CREATE DATABASE "' + dbname + '"');
  const runner = async (file, args, variables) =>
    run(target, [
      "env",
      ...Object.entries(variables).map(([k, v]) => k + "=" + v),
      "bash",
      "/rehearsal/" + file,
      ...args,
    ]);
  for (const file of ["create.sh", "restore.sh"])
    run(
      target,
      ["bash", "-c", "cat > /rehearsal/" + file],
      readFileSync("ops/backup/" + file),
    );
  stage = "ephemeral recovery key and encryption";
  run(target, [
    "bash",
    "-ec",
    "mkdir -m 700 /rehearsal/keys; GNUPGHOME=/rehearsal/keys gpg --batch --pinentry-mode loopback --passphrase '' --quick-gen-key 'Synthetic rehearsal' rsa3072 encr 1d",
  ]);
  const fingerprint = run(target, [
    "gpg",
    "--homedir",
    "/rehearsal/keys",
    "--with-colons",
    "--list-keys",
  ])
    .toString()
    .split("\n")
    .find((l) => l.startsWith("fpr:"))
    .split(":")[9];
  // Pipe pg_dump from the source to the backup script without storing plaintext on host disk.
  // The backup script itself connects to source via a socket there; only public key is provided.
  const work = "/tmp/synyp-backup-" + tag;
  run(source, ["mkdir", "-m", "700", work]);
  let archive, checksum, name;
  try {
    const pub = run(target, [
      "gpg",
      "--homedir",
      "/rehearsal/keys",
      "--export",
      fingerprint,
    ]);
    run(source, ["mkdir", "-m", "700", work + "/keys"]);
    run(
      source,
      ["gpg", "--homedir", work + "/keys", "--batch", "--import"],
      pub,
    );
    run(
      source,
      ["bash", "-c", "cat > " + work + "/create.sh"],
      readFileSync("ops/backup/create.sh"),
    );
    name = run(source, [
      "env",
      "PGUSER=" + sourceUser,
      "PGDATABASE=" + sourceDb,
      "BACKUP_DIR=" + work,
      "GNUPGHOME=" + work + "/keys",
      "BACKUP_RECIPIENT=" + fingerprint,
      "bash",
      work + "/create.sh",
    ])
      .toString()
      .trim();
    if (!/^synyp-[\w.-]+\.dump\.gpg$/.test(name))
      throw Error("Unexpected archive");
    archive = run(source, ["cat", work + "/" + name]);
    checksum = run(source, ["cat", work + "/" + name + ".sha256"]);
  } finally {
    run(source, ["rm", "-rf", "--", work]);
  }
  stage = "verify checksum and restore";
  for (const [file, bytes] of [
    [name, archive],
    [name + ".sha256", checksum],
  ])
    run(target, ["bash", "-c", "cat > /rehearsal/" + file], bytes);
  const originalQueries = sql(
    source,
    sourceUser,
    sourceDb,
    readFileSync("ops/postgres/original-columns.sql"),
  );
  const originalHashes = sql(source, sourceUser, sourceDb, originalQueries);
  const before = sql(source, sourceUser, sourceDb, manifest);
  await runner("restore.sh", ["/rehearsal/" + name], {
    GNUPGHOME: "/rehearsal/keys",
    PGHOST: "/var/run/postgresql",
    PGUSER: "postgres",
    PGDATABASE: dbname,
  });
  if (pg(manifest) !== before) throw Error("Restored rows differ");
  stage = "roles and ownership on verified restore";
  pg(readFileSync("ops/postgres/new-database-roles.sql"));
  pg(readFileSync("ops/postgres/adopt-existing.sql"));
  const migrationSecret = randomBytes(32).toString("hex"),
    runtimeSecret = randomBytes(32).toString("hex");
  pg(
    "ALTER ROLE synyp_migrator PASSWORD '" +
      migrationSecret +
      "'; ALTER ROLE synyp_runtime PASSWORD '" +
      runtimeSecret +
      "'",
  );
  const port = docker(["port", target, "5432/tcp"])
    .toString()
    .trim()
    .match(/^127\.0\.0\.1:(\d+)$/)[1];
  const url = (role, pwd) =>
    "postgresql://" + role + ":" + pwd + "@127.0.0.1:" + port + "/" + dbname;
  stage = "deploy migrations to verified copy";
  if (process.argv.includes("--migration-image")) {
    const migrateImage = (dbName) => {
      env.MIGRATION_DATABASE_URL =
        "postgresql://synyp_migrator:" +
        migrationSecret +
        "@127.0.0.1:5432/" +
        dbName;
      try {
        docker([
          "run",
          "--rm",
          "--read-only",
          "--tmpfs",
          "/tmp",
          "--network",
          "container:" + target,
          "-e",
          "MIGRATION_DATABASE_URL",
          process.env.REHEARSAL_MIGRATOR_IMAGE || "synyp-migrator:44c9b811",
        ]);
      } finally {
        delete env.MIGRATION_DATABASE_URL;
      }
    };
    const empty = "synyp_migration_check";
    sql(
      target,
      "postgres",
      "postgres",
      "CREATE DATABASE " + empty + " OWNER synyp_owner",
    );
    sql(
      target,
      "postgres",
      "postgres",
      "ALTER ROLE synyp_migrator IN DATABASE " +
        empty +
        " SET role TO synyp_owner",
    );
    migrateImage(empty);
    if (
      sql(
        target,
        "postgres",
        empty,
        'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL',
      ) !==
      String(
        readdirSync("prisma/migrations", { withFileTypes: true }).filter((e) =>
          e.isDirectory(),
        ).length,
      )
    )
      throw Error("Migration count mismatch");
    migrateImage(dbname);
    console.log("PASS migration image: fresh database and restored copy");
  } else {
    const empty = "synyp_migration_check";
    sql(
      target,
      "postgres",
      "postgres",
      "CREATE DATABASE " + empty + " OWNER synyp_owner",
    );
    sql(
      target,
      "postgres",
      "postgres",
      "ALTER ROLE synyp_migrator IN DATABASE " +
        empty +
        " SET role TO synyp_owner",
    );
    execFileSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      {
        env: {
          ...env,
          MIGRATION_DATABASE_URL: url(
            "synyp_migrator",
            migrationSecret,
          ).replace(dbname, empty),
        },
        stdio: "pipe",
      },
    );
    if (
      sql(
        target,
        "postgres",
        empty,
        `select count(*) from "_prisma_migrations" where finished_at is not null`,
      ) !==
      String(
        readdirSync("prisma/migrations", { withFileTypes: true }).filter((d) =>
          d.isDirectory(),
        ).length,
      )
    )
      throw Error("Clean migration count mismatch");
    console.log("PASS clean database migration");
    execFileSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      {
        env: {
          ...env,
          MIGRATION_DATABASE_URL: url("synyp_migrator", migrationSecret),
        },
        stdio: "pipe",
      },
    );
  }
  const grants = readFileSync("ops/postgres/runtime-grants.sql");
  run(
    target,
    [
      "env",
      "PGPASSWORD=" + migrationSecret,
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
      dbname,
    ],
    grants,
  );
  const after = new Set(pg(manifest).split("\n"));
  if (before.split("\n").some((row) => !after.has(row)))
    throw Error("Business rows changed after migration");
  if (pg(originalQueries) !== originalHashes)
    throw Error("Original rows changed after migration");
  console.log(
    "PASS original columns and row counts in all",
    originalHashes.split("\n").length,
    "source tables",
  );
  stage = "backup reader";
  pg(readFileSync("ops/postgres/backup-reader.sql"));
  run(target, [
    "env",
    "PGDATABASE=" + dbname,
    "PGUSER=synyp_backup",
    "PGOPTIONS=-c default_transaction_read_only=on",
    "bash",
    "-ec",
    "pg_dump --format=custom --no-password >/dev/null",
  ]);
  console.log("PASS dedicated backup reader can dump the restored schema");
  stage = "runtime access";
  const { default: pgClient } = await import("pg");
  const client = new pgClient.Client({
    connectionString: url("synyp_runtime", runtimeSecret),
  });
  await client.connect();
  try {
    await client.query('SELECT id FROM "FinanceStatement" LIMIT 0');
    for (const q of [
      'UPDATE "FinanceStatement" SET "amountTiyn"=0 WHERE false',
      'UPDATE "TeacherContribution" SET body=body WHERE false',
      'DELETE FROM "TeacherContribution" WHERE false',
      'TRUNCATE "TeacherContribution"',
      'ALTER TABLE "TeacherContribution" DISABLE TRIGGER contribution_guard',
      "CREATE TABLE public.synyp_forbidden_probe(id integer)",
      "SET ROLE synyp_owner",
    ]) {
      let denied = false;
      try {
        await client.query(q);
      } catch (e) {
        denied = e.code === "42501";
      }
      if (!denied) throw Error("Unexpected privilege");
    }
  } finally {
    await client.end();
  }
  if (process.argv.includes("--image-smoke")) {
    stage = "production image smoke on restored DB";
    const app = "synyp-smoke-" + tag;
    Object.assign(env, {
      DATABASE_URL: url("synyp_runtime", runtimeSecret).replace(
        ":" + port + "/",
        ":5432/",
      ),
      APP_ORIGIN: "https://synyp.invalid",
      SITE_URL: "https://synyp.invalid",
      DEPLOYMENT_ENV: "production",
      PRODUCTION_APPROVED: "yes",
      AUTH_SECRET: randomBytes(32).toString("hex"),
      MAIL_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
      MFA_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
    });
    docker([
      "run",
      "-d",
      "--read-only",
      "--tmpfs",
      "/tmp",
      "--tmpfs",
      "/app/.next/cache:uid=1000,gid=1000",
      "--name",
      app,
      "--network",
      "container:" + target,
      ...[
        "DATABASE_URL",
        "APP_ORIGIN",
        "SITE_URL",
        "DEPLOYMENT_ENV",
        "PRODUCTION_APPROVED",
        "AUTH_SECRET",
        "MAIL_ENCRYPTION_KEY",
        "MFA_ENCRYPTION_KEY",
      ].flatMap((k) => ["-e", k]),
      process.env.REHEARSAL_RUNTIME_IMAGE || "synyp-runtime:44c9b811",
    ]);
    created.push(app);
    let healthy = false;
    for (let i = 0; i < 30; i++) {
      try {
        run(app, [
          "node",
          "-e",
          "(async()=>{for(const p of ['/api/health','/groups'])if(!(await fetch('http://127.0.0.1:3000'+p)).ok)process.exit(1);if((await fetch('http://127.0.0.1:3000/api/internal/mail',{method:'POST'})).status!==404)process.exit(1)})().catch(()=>process.exit(1))",
        ]);
        healthy = true;
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    if (!healthy) throw Error("Runtime not healthy");
    console.log(
      "PASS read-only image health, SSR catalog and private mail gate",
    );
  }
  console.log(
    "PASS encrypted backup, restore, manifest, ownership, migrations, grants and runtime denial. Source: " +
      (synthetic ? "synthetic" : "offline local copy"),
  );
  console.log(
    "Restored aggregates:",
    pg(
      'SELECT json_build_object(\'users\',(SELECT count(*) FROM "User"),\'verifiedEmails\',(SELECT count(*) FROM "User" WHERE "emailVerified"),\'groups\',(SELECT count(*) FROM "Group"),\'sessions\',(SELECT count(*) FROM "Session"),\'profiles\',(SELECT count(*) FROM "TeacherProfile"),\'financialLines\',(SELECT count(*) FROM "FinanceLine"),\'statements\',(SELECT count(*) FROM "FinanceStatement"),\'migrations\',(SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL))',
    ),
  );
  console.log(
    before
      .split("\n")
      .map((row) => row.split("|").slice(0, 2).join(": "))
      .join(", "),
  );
} catch (e) {
  console.error(
    "FAIL at " + stage + " (" + (e.code || e.status || "validation") + ").",
  );
  process.exitCode = 1;
} finally {
  for (const name of created.reverse()) docker(["rm", "-f", name]);
}

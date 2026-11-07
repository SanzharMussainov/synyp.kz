import { execFileSync } from "node:child_process";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { dpapi } from "../scripts/local-dpapi.mjs";
import {
  currentAvatarEnvironment,
  stopServer,
  startServer,
  setRestoredAvatarEnvironment,
} from "./server";
import { guard } from "./guard";

function docker(args: string[], input?: Buffer | string, env = process.env) {
  try {
    return execFileSync("docker", args, {
      input,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      maxBuffer: 128 * 1024 * 1024,
      windowsHide: true,
      timeout: 120000,
    });
  } catch {
    throw Error("Isolated avatar Docker operation failed");
  }
}
export async function restoreAvatarRuntime() {
  guard();
  const { container, volume } = currentAvatarEnvironment();
  const image = process.env.E2E_RUNTIME_IMAGE!;
  const probe = docker([
    "exec",
    container,
    "node",
    "-e",
    `
    const fs=require('fs'),p='/data/avatars/.link-probe';
    if(process.getuid()!==1000||process.getgid()!==1000)process.exit(1);
    const root=fs.statSync('/data/avatars');if(root.uid!==1000||root.gid!==1000)process.exit(1);
    fs.writeFileSync(p,'synthetic',{flag:'wx',mode:0o600});
    try{fs.linkSync(p,p+'-link');const a=fs.statSync(p),b=fs.statSync(p+'-link');
      if(a.ino!==b.ino||a.nlink!==2)process.exitCode=1;
      console.log(JSON.stringify({uid:process.getuid(),gid:process.getgid(),hardLinks:a.ino===b.ino&&a.nlink===2}));
    }finally{fs.unlinkSync(p);if(fs.existsSync(p+'-link'))fs.unlinkSync(p+'-link');}
  `,
  ]);
  const permissions = JSON.parse(probe.toString());
  await stopServer();
  const entries = JSON.parse(
    docker([
      "run",
      "--rm",
      "--network",
      "none",
      "--read-only",
      "--mount",
      "type=volume,src=" + volume + ",dst=/data/avatars,readonly",
      image,
      "node",
      "-e",
      `
      const fs=require('fs'),crypto=require('crypto'),rows=[];
      for(const area of ['pending','approved'])for(const name of fs.readdirSync('/data/avatars/'+area)){
        if(!/^[a-f0-9-]+[.]webp$/.test(name))throw Error('Unexpected file');
        const path='/data/avatars/'+area+'/'+name,body=fs.readFileSync(path),stat=fs.statSync(path);
        if(stat.uid!==1000||stat.gid!==1000||(stat.mode&0o077)!==0)throw Error('File permissions');
        rows.push({path:area+'/'+name,data:body.toString('base64'),sha256:crypto.createHash('sha256').update(body).digest('hex')});
      }
      console.log(JSON.stringify(rows));
    `,
    ]).toString(),
  ) as { path: string; data: string; sha256: string }[];
  if (
    entries.filter((e) => e.path.startsWith("pending/")).length !== 1 ||
    entries.filter((e) => e.path.startsWith("approved/")).length !== 1
  )
    throw Error("Expected pending and approved synthetic images");
  const pg = (name: string, database: string, query: Buffer | string) =>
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
        name === "toptap-dev-test-db-1" ? "synyp_test" : "postgres",
        "-d",
        database,
      ],
      query,
    );
  const manifest = readFileSync("ops/postgres/all-table-manifest.sql");
  const before = pg("toptap-dev-test-db-1", "synyp_test", manifest);
  const dump = docker([
    "exec",
    "toptap-dev-test-db-1",
    "pg_dump",
    "-Fc",
    "-U",
    "synyp_test",
    "-d",
    "synyp_test",
  ]);
  const config = Object.fromEntries(
    [
      "DATABASE_URL",
      "AUTH_SECRET",
      "MFA_ENCRYPTION_KEY",
      "MAIL_ENCRYPTION_KEY",
    ].map((key) => [key, process.env[key]!]),
  );
  const payload = Buffer.from(
    JSON.stringify({ dump: dump.toString("base64"), entries, config }),
  );
  const id = randomUUID(),
    root = join(process.env.LOCALAPPDATA!, "Synyp", "recovery");
  mkdirSync(root, { recursive: true });
  const archive = join(root, id + ".avatars-joint.dpapi");
  writeFileSync(archive, dpapi("Protect", payload), { flag: "wx" });
  const restoredBytes = dpapi("Unprotect", readFileSync(archive));
  if (!restoredBytes.equals(payload))
    throw Error("Joint archive verification failed");
  const restored = JSON.parse(restoredBytes.toString()) as {
    dump: string;
    entries: typeof entries;
    config: Record<string, string>;
  };
  const database = "synyp-avatar-restore-" + id,
    restoredVolume = "synyp-avatar-test-" + id;
  const env = {
    ...process.env,
    POSTGRES_PASSWORD: randomBytes(32).toString("hex"),
  };
  docker(
    [
      "run",
      "-d",
      "--name",
      database,
      "--network",
      "toptap-dev_default",
      "--tmpfs",
      "/var/lib/postgresql/data",
      "-e",
      "POSTGRES_PASSWORD",
      "-e",
      "POSTGRES_DB=synyp_test",
      "postgres:17-bookworm",
    ],
    undefined,
    env,
  );
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      pg(database, "synyp_test", "SELECT 1");
      ready = true;
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  if (!ready) throw Error("Restore cluster unavailable");
  docker(
    [
      "exec",
      "-i",
      database,
      "pg_restore",
      "--exit-on-error",
      "--no-owner",
      "--no-privileges",
      "-U",
      "postgres",
      "-d",
      "synyp_test",
    ],
    Buffer.from(restored.dump, "base64"),
  );
  if (!before.equals(pg(database, "synyp_test", manifest)))
    throw Error("Restored database manifest mismatch");
  pg(
    database,
    "synyp_test",
    readFileSync("ops/postgres/new-database-roles.sql"),
  );
  pg(database, "synyp_test", readFileSync("ops/postgres/adopt-existing.sql"));
  const password = decodeURIComponent(
    new URL(restored.config.DATABASE_URL!).password,
  );
  if (!/^[a-f0-9]{64}$/.test(password))
    throw Error("Synthetic runtime password required");
  pg(
    database,
    "synyp_test",
    `ALTER ROLE synyp_runtime PASSWORD '${password}';`,
  );
  pg(
    database,
    "synyp_test",
    "SET ROLE synyp_owner;\n" +
      readFileSync("ops/postgres/runtime-grants.sql", "utf8"),
  );
  docker(["volume", "create", restoredVolume]);
  docker([
    "run",
    "--rm",
    "--network",
    "none",
    "--user",
    "0:0",
    "--mount",
    "type=volume,src=" + restoredVolume + ",dst=/data/avatars",
    image,
    "node",
    "-e",
    "require('fs').chownSync('/data/avatars',1000,1000);require('fs').chmodSync('/data/avatars',0o700)",
  ]);
  docker(
    [
      "run",
      "--rm",
      "-i",
      "--network",
      "none",
      "--read-only",
      "--mount",
      "type=volume,src=" + restoredVolume + ",dst=/data/avatars",
      image,
      "node",
      "-e",
      `
    const fs=require('fs'),crypto=require('crypto');let input='';
    process.stdin.on('data',x=>input+=x);process.stdin.on('end',()=>{
      for(const row of JSON.parse(input)){
        const parts=row.path.split('/');if(parts.length!==2||!['pending','approved'].includes(parts[0])||!/^[a-f0-9-]+[.]webp$/.test(parts[1]))throw Error('Unsafe path');
        const bytes=Buffer.from(row.data,'base64');
        if(crypto.createHash('sha256').update(bytes).digest('hex')!==row.sha256)throw Error('Digest mismatch');
        const directory='/data/avatars/'+row.path.split('/')[0];
        fs.mkdirSync(directory,{recursive:true,mode:0o700});
        fs.writeFileSync('/data/avatars/'+row.path,bytes,{flag:'wx',mode:0o600});
      }
    });
  `,
    ],
    JSON.stringify(restored.entries),
  );
  Object.assign(process.env, restored.config);
  setRestoredAvatarEnvironment(database, restoredVolume);
  await startServer(false);
  const stats = {
    image,
    sourceVolume: volume,
    restoredVolume,
    database,
    archive,
    ...permissions,
    fileCount: entries.length,
    fileHashes: entries.map((e) => ({ path: e.path, sha256: e.sha256 })),
    databaseTables: before.toString().trim().split("\n").length,
    databaseHash: createHash("sha256").update(before).digest("hex"),
    restored: true,
  };
  writeFileSync(
    ".docker-local/avatar-linux-restore.json",
    JSON.stringify(stats, null, 2),
  );
}

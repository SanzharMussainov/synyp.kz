// Local release of the committed tree for the main local database (port 3001), built
// like the release of 5 November 2026 but from `git archive`-equivalent files:
//   npm run local:release               build %LOCALAPPDATA%\Synyp\releases\<commit>
//   npm run local:release -- --activate make it the one `npm run local:start` runs,
//                                       only if toptap_dev has exactly its migrations
// The release folder holds no configuration: scripts/local-server.mjs reads .env.local
// of the project at start. Nothing is deleted; an existing release is reused.
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { parse } from "dotenv";
import pg from "pg";
import { requiredMigrations } from "./main-migration-rehearsal.mjs";

const git = (args, opts = {}) =>
  execFileSync("git", args, { maxBuffer: 512 * 1024 * 1024, ...opts });
const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const revision = git(["rev-parse", "HEAD"]).toString().trim();
const releases = path.join(
  process.env.LOCALAPPDATA ?? fail("LOCALAPPDATA не задан"),
  "Synyp",
  "releases",
);
const release = path.join(releases, revision);
// Next.js links external packages (@prisma/client, pg, argon2, sharp) from
// .next/node_modules. On Windows these are junctions with ABSOLUTE targets, so a
// release works only in the folder it was built in: it is built in place, and every
// link must open before the release counts as ready.
function brokenLinks(dir) {
  const root = path.join(dir, ".next", "node_modules");
  if (!existsSync(root)) return [".next/node_modules"];
  const broken = [];
  for (const name of readdirSync(root)) {
    const entries = name.startsWith("@")
      ? readdirSync(path.join(root, name)).map((n) => path.join(name, n))
      : [name];
    for (const entry of entries)
      try {
        statSync(path.join(root, entry, "package.json"));
      } catch {
        broken.push(entry);
      }
  }
  return broken;
}
const ready = () =>
  existsSync(path.join(release, ".next", "BUILD_ID")) &&
  existsSync(path.join(release, "RELEASE.json")) &&
  brokenLinks(release).length === 0;

if (process.argv.includes("--activate")) {
  if (!ready())
    fail(
      `Релиз ${revision.slice(0, 12)} не собран или повреждён: npm run local:release.`,
    );
  const expected = JSON.parse(
    readFileSync(path.join(release, "RELEASE.json"), "utf8"),
  ).migrations;
  const client = new pg.Client({
    connectionString: parse(readFileSync(".env.local")).DATABASE_URL,
  });
  await client.connect();
  let applied = [];
  try {
    await client.query("BEGIN READ ONLY");
    applied = (
      await client.query(
        `SELECT "migration_name" FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL ORDER BY 1`,
      )
    ).rows.map((r) => r.migration_name);
  } finally {
    await client.end();
  }
  if (applied.join() !== expected.join())
    fail(
      `Схема toptap_dev (${applied.length} миграций) не совпадает с релизом (${expected.length}). Релиз не активирован.`,
    );
  writeFileSync(path.join(releases, "current.txt"), revision + "\n");
  console.log(
    `PASS: активирован релиз ${revision.slice(0, 12)}. Запуск: npm run local:start`,
  );
  process.exit(0);
}

if (git(["status", "--porcelain", "--untracked-files=no"]).toString().trim())
  fail("Есть незакоммиченные изменения: релиз собирается только из коммита.");
if (ready()) {
  console.log(`Релиз ${revision.slice(0, 12)} уже собран: ${release}`);
  process.exit(0);
}
if (existsSync(release))
  fail(
    `Каталог ${release} существует, но сборка в нём не завершена или повреждена. Удалите его и повторите.`,
  );
// Built in place; RELEASE.json, written last, marks a complete release.
const work = release;
mkdirSync(work, { recursive: true });
console.log(`Файлы коммита ${revision.slice(0, 12)} → ${work}`);
const entries = git(["ls-tree", "-r", "-z", "HEAD"])
  .toString("utf8")
  .split("\0")
  .filter(Boolean)
  .map((line) => {
    const [meta, file] = line.split("\t");
    const [mode, type, id] = meta.split(" ");
    return { mode, type, id, file };
  })
  .filter((e) => e.type === "blob" && e.mode !== "120000");
const blobs = git(["cat-file", "--batch"], {
  input: entries.map((e) => e.id).join("\n") + "\n",
});
for (let pos = 0, i = 0; pos < blobs.length; i++) {
  const end = blobs.indexOf(10, pos);
  const length = Number(blobs.subarray(pos, end).toString().split(" ")[2]);
  const out = path.join(work, ...entries[i].file.split("/"));
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, blobs.subarray(end + 1, end + 1 + length));
  pos = end + 1 + length + 1;
}
// No private configuration and no database variables in the build environment.
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([k]) =>
      !/^(DATABASE_URL|MIGRATION_DATABASE_URL|FINANCE_ADMIN_DATABASE_URL|FIXTURE_DATABASE_URL|TEST_DATABASE_URL|AUTH_SECRET|MFA_ENCRYPTION_KEY|MAIL_ENCRYPTION_KEY|POSTGRES_PASSWORD|RUNTIME_DB_PASSWORD)$/.test(
        k,
      ),
  ),
);
env.NEXT_TELEMETRY_DISABLED = "1";
const npm = process.env.npm_execpath;
if (!npm) fail("Запускайте через npm run local:release.");
for (const [label, args] of [
  ["npm ci", [npm, "ci", "--no-audit", "--no-fund"]],
  ["prisma generate", ["node_modules/prisma/build/index.js", "generate"]],
  ["next build", ["node_modules/next/dist/bin/next", "build"]],
]) {
  console.log(`== ${label}`);
  const r = spawnSync(process.execPath, args, {
    cwd: work,
    env,
    stdio: "inherit",
    windowsHide: true,
  });
  if (r.status !== 0)
    fail(`${label} не удался. Незавершённая сборка оставлена в ${work}.`);
}
const broken = brokenLinks(work);
if (broken.length)
  fail(`Ссылки внешних пакетов сборки не открываются: ${broken.join(", ")}.`);
writeFileSync(
  path.join(work, "RELEASE.json"),
  JSON.stringify(
    {
      revision,
      builtAt: new Date().toISOString(),
      migrations: requiredMigrations(work),
    },
    null,
    2,
  ),
);
console.log(`PASS: релиз ${revision.slice(0, 12)} собран: ${release}`);
console.log(
  "Активация — после переноса базы: npm run local:release -- --activate",
);

// Moves the main local database toptap_dev to this build. Owner approval of
// 13 November 2026 (pgcrypto and the schemas synyp_admin/synyp_crypto included).
// Windows + Docker Desktop, from the project folder, with the application stopped:
//   npm run db:migrate-main -- --after-verified-rehearsal
// Order, stopping at the first failure:
//  1. preflight: committed tree, passed rehearsal of the same migrations, database
//     container stopped cleanly, nothing on port 3001, private configuration present;
//  2. fresh encrypted backup with a verified restore (scripts/backup-local-before-rotation.mjs);
//  3. start the database container; the DBA works through the container's socket;
//  4. scripts/main-migration-apply.mjs: prerequisites, synyp_finance_admin, migrations
//     from the committed tree, grants, verification. Existing passwords are not changed;
//  5. .env.finance-admin.local with the new role's credentials (git-ignored, this
//     machine only), and the local release of this commit is activated if it is built.
// Prints no secret and no personal data. The database container is left running.
//
// Later migrations of the already moved database (the same steps and checks, but no
// password changes and .env.finance-admin.local is kept as it is):
//   npm run db:migrate-main -- --after-verified-rehearsal --update
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import net from "node:net";
import path from "node:path";
import { parse } from "dotenv";
import { requiredMigrations } from "./main-migration-rehearsal.mjs";
import {
  exportCommittedPrisma,
  migrateExisting,
} from "./main-migration-apply.mjs";

const container = "toptap-dev-db-1";
const docker = (args, input) =>
  execFileSync("docker", ["--context", "desktop-linux", ...args], {
    input,
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const redact = (text) =>
  String(text).replace(/postgres(?:ql)?:\/\/\S+/g, "<connection>");
let stage = "preflight",
  changed = false,
  backupId = "",
  exitCode = 1;
try {
  const flags = process.argv.slice(2);
  const update = flags[1] === "--update";
  if (
    flags[0] !== "--after-verified-rehearsal" ||
    flags.length > (update ? 2 : 1)
  )
    throw new Error(
      "Запустите с --after-verified-rehearsal (для уже перенесённой базы — ещё и --update) после npm run db:rehearse-main.",
    );
  // ---- 1. Preflight: nothing is changed here.
  if (git("status", "--porcelain", "--untracked-files=no"))
    throw new Error(
      "Есть незакоммиченные изменения: переносятся только закоммиченные миграции.",
    );
  const revision = git("rev-parse", "HEAD");
  const required = requiredMigrations(process.cwd());
  const rehearsal = JSON.parse(
    readFileSync(".docker-local/main-migration-rehearsal.json", "utf8"),
  );
  const rehearsed = [
    ...required.slice(0, rehearsal.migrationsBefore),
    ...(rehearsal.applied ?? []),
  ];
  if (
    !rehearsal.passed ||
    Date.now() - Date.parse(rehearsal.at) > 7 * 86400000 ||
    rehearsed.join() !== required.join()
  )
    throw new Error(
      "Нет успешной репетиции этих же миграций за последние 7 дней: npm run db:rehearse-main.",
    );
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
    throw new Error("Ожидается локальный Docker Desktop.");
  const info = JSON.parse(docker(["inspect", container]))[0];
  if (info.State.Running || info.State.ExitCode !== 0)
    throw new Error(
      `${container} должен быть остановлен корректно (сейчас ${info.State.Status}, код ${info.State.ExitCode}).`,
    );
  const env = Object.fromEntries(
    info.Config.Env.map((e) => [
      e.slice(0, e.indexOf("=")),
      e.slice(e.indexOf("=") + 1),
    ]),
  );
  const dbaUser = env.POSTGRES_USER,
    database = env.POSTGRES_DB || dbaUser;
  if (dbaUser !== "toptap_dev" || database !== "toptap_dev")
    throw new Error("Неожиданные пользователь или база контейнера.");
  const busy = await new Promise((resolve) => {
    const s = net.connect(
      { host: "127.0.0.1", port: 3001 },
      () => (s.destroy(), resolve(true)),
    );
    s.on("error", () => resolve(false));
  });
  if (busy)
    throw new Error(
      "Порт 3001 занят: остановите приложение (npm run local:stop).",
    );
  const migratorUrl = parse(
    readFileSync(".env.migrate.local"),
  ).MIGRATION_DATABASE_URL;
  const runtimeUrl = parse(readFileSync(".env.local")).DATABASE_URL;
  for (const [url, role] of [
    [migratorUrl, "synyp_migrator"],
    [runtimeUrl, "synyp_runtime"],
  ]) {
    const u = new URL(url ?? "about:blank");
    if (
      u.host !== "127.0.0.1:5433" ||
      u.pathname !== "/toptap_dev" ||
      u.username !== role ||
      !u.password
    )
      throw new Error(
        `Неожиданное подключение ${role} в приватной конфигурации.`,
      );
  }
  // First move: the trusted tool's role gets a new password and a new file.
  // Update: both must already exist, and the existing password is kept.
  let financeAdminPassword;
  if (!update && existsSync(".env.finance-admin.local"))
    throw new Error(
      ".env.finance-admin.local уже существует: перенос уже выполнялся. Для следующих миграций: npm run db:migrate-main -- --after-verified-rehearsal --update",
    );
  if (update) {
    if (
      !existsSync(".env.finance-admin.local") ||
      !existsSync(".docker-local/main-migration.json")
    )
      throw new Error(
        "Режим --update только для уже перенесённой базы: нет .env.finance-admin.local или отчёта о первом переносе.",
      );
    const u = new URL(
      parse(readFileSync(".env.finance-admin.local"))
        .FINANCE_ADMIN_DATABASE_URL ?? "about:blank",
    );
    financeAdminPassword = decodeURIComponent(u.password);
    if (
      u.host !== "127.0.0.1:5433" ||
      u.pathname !== "/toptap_dev" ||
      u.username !== "synyp_finance_admin" ||
      !/^[0-9a-f]{64}$/.test(financeAdminPassword)
    )
      throw new Error(
        "Неожиданное подключение synyp_finance_admin в .env.finance-admin.local.",
      );
  }
  console.log(
    `Ревизия ${revision.slice(0, 12)}; репетиция ${rehearsal.at}; миграций в сборке ${required.length}.`,
  );

  // ---- 2. Fresh backup with a verified restore (reads the stopped volume only).
  stage = "backup";
  const backup = spawnSync(
    process.execPath,
    ["scripts/backup-local-before-rotation.mjs"],
    {
      encoding: "utf8",
      windowsHide: true,
    },
  );
  backupId =
    /PASS restore and business manifest ([0-9a-f-]{36})/.exec(
      backup.stdout,
    )?.[1] ?? "";
  if (backup.status !== 0 || !backupId)
    throw new Error("Резервная копия не создана или не проверена.");
  console.log(
    `PASS резервная копия ${backupId} (%LOCALAPPDATA%\\Synyp\\recovery\\${backupId}.dump.dpapi), восстановление проверено.`,
  );

  // ---- 3. Start the database.
  stage = "database start";
  docker(["start", container]);
  changed = true;
  docker([
    "exec",
    container,
    "bash",
    "-ec",
    "for i in $(seq 1 120); do pg_isready -q -U toptap_dev -d toptap_dev && exit 0; sleep 1; done; exit 1",
  ]);
  const sql = (text) =>
    docker(
      [
        "exec",
        "-i",
        container,
        "psql",
        "-XqAt",
        "-v",
        "ON_ERROR_STOP=1",
        "-U",
        dbaUser,
        "-d",
        database,
      ],
      text,
    )
      .toString()
      .split(/\r?\n/);

  // ---- 4. Migration.
  stage = "migration";
  const exportDir = path.join(
    ".docker-local",
    `migrate-${revision.slice(0, 12)}-${Date.now()}`,
  );
  exportCommittedPrisma(process.cwd(), exportDir);
  const pending = ".env.finance-admin.local.pending";
  const result = await migrateExisting({
    sql,
    financeAdminPassword,
    migratorUrl,
    runtimeUrl,
    financeAdminUrl: (p) =>
      `postgresql://synyp_finance_admin:${p}@127.0.0.1:5433/toptap_dev`,
    prismaConfig: path.join(exportDir, "prisma.config.ts"),
    projectDir: process.cwd(),
  });

  // ---- 5. Credentials of the trusted tool, this machine only; activate the release.
  const { summary } = result;
  stage = "finance admin credentials file";
  if (!update) {
    writeFileSync(
      pending,
      `FINANCE_ADMIN_DATABASE_URL=postgresql://synyp_finance_admin:${result.financeAdminPassword}@127.0.0.1:5433/toptap_dev\n`,
      { flag: "wx", mode: 0o600 },
    );
    renameSync(pending, ".env.finance-admin.local");
  }
  const releases = path.join(process.env.LOCALAPPDATA, "Synyp", "releases");
  const release = path.join(releases, revision);
  const built =
    existsSync(path.join(release, ".next", "BUILD_ID")) &&
    existsSync(path.join(release, "RELEASE.json"));
  if (built) writeFileSync(path.join(releases, "current.txt"), revision + "\n");
  mkdirSync(".docker-local", { recursive: true });
  // The report of the first move stays; every update gets its own report.
  writeFileSync(
    update
      ? `.docker-local/main-migration-update-${Date.now()}.json`
      : ".docker-local/main-migration.json",
    JSON.stringify(
      {
        at: new Date().toISOString(),
        revision,
        backupId,
        update,
        releaseActivated: built,
        ...summary,
      },
      null,
      2,
    ),
  );
  console.log(
    `PASS: toptap_dev ${update ? "обновлена" : "перенесена"} (${summary.migrationsBefore} → ${required.length} миграций), данные ${summary.tables} таблиц не изменились.`,
  );
  console.log(
    update
      ? "Пароли не менялись, .env.finance-admin.local оставлен как есть."
      : "Учётные данные доверенного инструмента записаны в .env.finance-admin.local (только эта машина).",
  );
  console.log(
    built
      ? `Активирован релиз ${revision.slice(0, 12)}: npm run local:start`
      : "Релиз этой ревизии не собран: npm run local:release, затем npm run local:release -- --activate и npm run local:start.",
  );
  console.log(
    `Администраторов: ${summary.administrators}. Назначение и второй фактор — npm run admin:operator (см. docs/MAIN_DB_MIGRATION_RUNBOOK.md).`,
  );
  exitCode = 0;
} catch (error) {
  console.error(`STOP на этапе «${stage}»: ${redact(error?.message ?? error)}`);
  if (changed)
    console.error(
      `База запущена и могла быть изменена. Не запускайте приложение. Резервная копия: ${backupId}. Сообщите Claude — восстановление выполняется отдельно.`,
    );
  else console.error("toptap_dev не изменялась.");
}
process.exit(exitCode);

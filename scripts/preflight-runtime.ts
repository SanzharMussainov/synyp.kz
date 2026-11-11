// Guard for `npm run dev` and `npm run start`. Next.js reads .env.local, which on the
// owner's machine points to the main database toptap_dev. The guard refuses to start
// code whose migrations are not exactly the ones applied to the target database.
// It only reads (READ ONLY transaction) and never migrates.
import nextEnv from "@next/env";
import pg from "pg";
import {
  classifyDatabase,
  redactConnectionStrings,
} from "../src/lib/db-target";
import {
  MIGRATION_STATUS_SQL,
  describeSchemaReport,
  evaluateSchema,
  type MigrationRow,
} from "../src/lib/schema-compat";

// @next/env is CommonJS: a named ESM import of loadEnvConfig fails at runtime.
const { loadEnvConfig } = nextEnv;
const mode = process.argv[2] === "start" ? "start" : "dev";
loadEnvConfig(process.cwd(), mode === "dev", {
  info: () => undefined,
  error: (...args: unknown[]) => console.error(...args),
});
const url = process.env.DATABASE_URL;
const target = classifyDatabase(url);
const stop = (reason: string) => {
  console.error(`Запуск next ${mode} остановлен: ${reason}`);
  console.error(
    "Подробности: npm run db:schema-check; правила — docs/SAFE_LOCAL_COMMANDS.md. Миграции не применялись.",
  );
  process.exit(1);
};
if (target.kind === "invalid") stop("DATABASE_URL не задан или некорректен.");
// Secrets of the trusted administrative path never belong to the public application.
if (process.env.FINANCE_ADMIN_DATABASE_URL)
  stop(
    "FINANCE_ADMIN_DATABASE_URL задан в окружении публичного приложения. Уберите его: он нужен только scripts/finance-admin.ts.",
  );
if (target.kind === "isolated-test") {
  console.log(
    `Предпроверка: тестовая БД ${target.label}, проверка схемы пропущена.`,
  );
  process.exit(0);
}
const client = new pg.Client({ connectionString: url });
try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  const rows = (await client.query<MigrationRow>(MIGRATION_STATUS_SQL)).rows;
  await client.query("ROLLBACK");
  const report = evaluateSchema(rows);
  if (!report.compatible)
    stop(
      `схема ${target.label} несовместима с этой веткой (${describeSchemaReport(report)}).`,
    );
  console.log(`Предпроверка: схема ${target.label} совместима.`);
} catch (error) {
  const { code, message } = error as { code?: string; message?: string };
  stop(
    `не удалось проверить схему ${target.label}${code ? ` (${code})` : ""}: ${redactConnectionStrings(message ?? "ошибка")}.`,
  );
} finally {
  await client.end().catch(() => undefined);
}

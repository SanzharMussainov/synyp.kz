// Read-only report: are the migrations of this branch applied to a database?
// Never migrates or writes; everything runs inside a READ ONLY transaction.
//   npm run db:schema-check
// Connection: SCHEMA_CHECK_DATABASE_URL, else MIGRATION_DATABASE_URL (environment or
// .env.migrate.local), else DATABASE_URL (environment or .env.local).
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { parse } from "dotenv";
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
import { REQUIRED_MIGRATIONS } from "../src/lib/schema-manifest";

const fromFile = (file: string, key: string) =>
  existsSync(file) ? parse(readFileSync(file))[key] : undefined;
const sources: [string, string | undefined][] = [
  ["SCHEMA_CHECK_DATABASE_URL", process.env.SCHEMA_CHECK_DATABASE_URL],
  ["MIGRATION_DATABASE_URL", process.env.MIGRATION_DATABASE_URL],
  [
    ".env.migrate.local",
    fromFile(".env.migrate.local", "MIGRATION_DATABASE_URL"),
  ],
  ["DATABASE_URL", process.env.DATABASE_URL],
  [".env.local", fromFile(".env.local", "DATABASE_URL")],
];
const [source, url] = sources.find(([, value]) => value) ?? [];
if (!url) {
  console.error("Адрес БД не найден: задайте SCHEMA_CHECK_DATABASE_URL.");
  process.exit(2);
}
const target = classifyDatabase(url);
console.log(
  `Проверка схемы (только чтение): ${target.label}, источник ${source}.`,
);

function digest(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}
// Informational only: Windows working trees may hold CRLF bytes, Git holds LF.
function checksumNote(name: string, stored: string | undefined) {
  if (!stored) return "";
  const file = `prisma/migrations/${name}/migration.sql`;
  if (!existsSync(file)) return " · файла миграции нет в этой ветке";
  const raw = readFileSync(file);
  const lf = Buffer.from(raw.toString("utf8").replace(/\r\n/g, "\n"));
  if (stored === digest(raw)) return " · checksum совпадает с файлом";
  if (stored === digest(lf)) return " · checksum совпадает с LF-версией файла";
  return " · checksum отличается от файла (проверьте окончания строк)";
}

const client = new pg.Client({ connectionString: url });
let exitCode = 2;
try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  const rows = (await client.query<MigrationRow>(MIGRATION_STATUS_SQL)).rows;
  const checksums = new Map<string, string>();
  await client.query("SAVEPOINT checksums");
  try {
    const result = await client.query<{
      migration_name: string;
      checksum: string;
    }>(
      'SELECT "migration_name", "checksum" FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL',
    );
    for (const row of result.rows)
      checksums.set(row.migration_name, row.checksum);
  } catch {
    // synyp_runtime may not read checksums; the status check does not need them.
    await client.query("ROLLBACK TO SAVEPOINT checksums");
  }
  await client.query("ROLLBACK");
  const report = evaluateSchema(rows);
  for (const name of REQUIRED_MIGRATIONS) {
    const state = report.missing.includes(name)
      ? report.failed.includes(name)
        ? "НЕ ЗАВЕРШЕНА"
        : "НЕ ПРИМЕНЕНА"
      : "применена";
    console.log(
      `  ${state.padEnd(12)} ${name}${checksumNote(name, checksums.get(name))}`,
    );
  }
  for (const name of report.unexpected)
    console.log(`  НЕИЗВЕСТНА   ${name} (есть в БД, нет в этой ветке)`);
  const required: readonly string[] = REQUIRED_MIGRATIONS;
  for (const name of report.failed.filter((n) => !required.includes(n)))
    console.log(`  НЕ ЗАВЕРШЕНА ${name} (нет в этой ветке)`);
  console.log(
    report.compatible
      ? `Итог: совместима (${REQUIRED_MIGRATIONS.length} миграций).`
      : `Итог: НЕСОВМЕСТИМА — ${describeSchemaReport(report)}. Миграции этой командой не применяются.`,
  );
  exitCode = report.compatible ? 0 : 1;
} catch (error) {
  const { code, message } = error as { code?: string; message?: string };
  console.error(
    `Проверка не выполнена${code ? ` (${code})` : ""}: ${redactConnectionStrings(message ?? "ошибка подключения")}`,
  );
  if (code === "42501")
    console.error(
      "У роли нет права читать _prisma_migrations. Для synyp_runtime его даёт ops/postgres/runtime-grants.sql после согласованного применения.",
    );
} finally {
  await client.end().catch(() => undefined);
}
process.exitCode = exitCode;

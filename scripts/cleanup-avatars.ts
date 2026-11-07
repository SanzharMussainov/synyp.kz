// Removes photo files that no record of the configured database references.
// Destructive, therefore guarded: explicit SYNYP_AVATAR_ROOT, compatible schema,
// and only a count (dry run) unless --apply is given.
//   npm run avatars:cleanup               — count only
//   npm run avatars:cleanup -- --apply    — delete
import { db } from "../src/lib/db";
import { classifyDatabase } from "../src/lib/db-target";
import {
  MIGRATION_STATUS_SQL,
  describeSchemaReport,
  evaluateSchema,
  type MigrationRow,
} from "../src/lib/schema-compat";
import { cleanAvatarFiles } from "../src/modules/reviews/avatar-files";

const apply = process.argv.includes("--apply");
const root = process.env.SYNYP_AVATAR_ROOT;
const target = classifyDatabase(process.env.DATABASE_URL);
if (!root) {
  console.error(
    "Очистка остановлена: задайте SYNYP_AVATAR_ROOT явно — каталог фотографий именно этой БД.",
  );
  process.exit(1);
}
console.log(
  `Очистка фотографий: БД ${target.label}, каталог ${root}, режим ${apply ? "удаление" : "только подсчёт"}.`,
);
try {
  const report = evaluateSchema(
    await db.$queryRawUnsafe<MigrationRow[]>(MIGRATION_STATUS_SQL),
  );
  if (!report.compatible) {
    console.error(
      `Очистка остановлена: схема несовместима (${describeSchemaReport(report)}).`,
    );
    process.exitCode = 1;
  } else {
    const count = await cleanAvatarFiles({ dryRun: !apply });
    console.log(
      apply
        ? `Удалено файлов без ссылок: ${count}.`
        : `Файлов без ссылок: ${count}. Для удаления повторите с --apply.`,
    );
  }
} catch (error) {
  const code = (error as { code?: unknown } | null)?.code;
  console.error(
    `Очистка не выполнена (${typeof code === "string" ? code : "error"}).`,
  );
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}

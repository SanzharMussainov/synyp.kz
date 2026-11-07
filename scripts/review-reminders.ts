// Queues review reminders into the encrypted outbox of the configured database.
// Outside the isolated test database it requires --confirm and a compatible schema.
//   npm run reviews:remind -- --confirm
import { db } from "../src/lib/db";
import { classifyDatabase } from "../src/lib/db-target";
import {
  MIGRATION_STATUS_SQL,
  describeSchemaReport,
  evaluateSchema,
  type MigrationRow,
} from "../src/lib/schema-compat";
import { prepareReviewReminders } from "../src/modules/reviews/reminders";

const target = classifyDatabase(process.env.DATABASE_URL);
console.log(`Напоминания об отзывах: БД ${target.label}.`);
if (target.kind !== "isolated-test" && !process.argv.includes("--confirm")) {
  console.error(
    "Команда добавляет письма в очередь этой БД. Повторите с --confirm после согласования.",
  );
  process.exit(1);
}
try {
  const report = evaluateSchema(
    await db.$queryRawUnsafe<MigrationRow[]>(MIGRATION_STATUS_SQL),
  );
  if (!report.compatible) {
    console.error(
      `Остановлено: схема несовместима (${describeSchemaReport(report)}).`,
    );
    process.exitCode = 1;
  } else
    console.log("Review reminders queued:", await prepareReviewReminders());
} finally {
  await db.$disconnect();
}

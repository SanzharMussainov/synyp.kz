import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
const url = process.env.MIGRATION_DATABASE_URL;
if (!url || new URL(url).username !== "synyp_migrator")
  throw new Error("Требуется отдельное подключение мигратора.");
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
  log: [],
});
const keys = ["ACCOUNT", "CONSENT", "AUDIT", "FINANCIAL", "BACKUP"];
try {
  const [key, days] = process.argv.slice(2);
  if (
    !key ||
    !keys.includes(key) ||
    !days ||
    !/^\d+$/.test(days) ||
    Number(days) < 1 ||
    Number(days) > 36500
  )
    throw new Error();
  await db.retentionPolicy.upsert({
    where: { key },
    create: { key, days: Number(days) },
    update: { days: Number(days), legalReviewRequired: true },
  });
  console.log(
    "Предлагаемый срок сохранён. Нужна правовая проверка; автоматическое удаление этой категории не включено.",
  );
} catch {
  console.error(
    "Использование: npm run retention:policy -- ACCOUNT|CONSENT|AUDIT|FINANCIAL|BACKUP количество_дней",
  );
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}

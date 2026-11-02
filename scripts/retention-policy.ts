import { db } from "../src/lib/db";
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

import { db } from "../src/lib/db";
try {
  const now = new Date();
  const results = await db.$transaction([
    db.session.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.actionToken.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.rateLimitBucket.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.outboxMessage.deleteMany({ where: { expiresAt: { lt: now } } }),
  ]);
  // Юридические категории не удаляем без утверждённой политики.
  console.log(
    `Удалены истёкшие технические записи: ${results.reduce((sum, row) => sum + row.count, 0)}.`,
  );
} catch {
  console.error("Очистка технических данных не выполнена.");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}

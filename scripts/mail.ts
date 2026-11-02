import { sendPendingMail } from "../src/modules/notifications/outbox";
import { db } from "../src/lib/db";
try {
  console.log(
    `Локальная очередь обработана. Писем: ${await sendPendingMail()}.`,
  );
} catch {
  console.error(
    "Ошибка локальной почты. Проверьте Mailpit и конфигурацию; приватные данные не выводятся.",
  );
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}

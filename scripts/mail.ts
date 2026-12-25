import { sendPendingMail } from "../src/modules/notifications/outbox";
import { queueTeacherReminders } from "../src/modules/applications/reminders";
import { queueReviewNotices } from "../src/modules/admin/review-notices";
import { db } from "../src/lib/db";
try {
  await queueTeacherReminders().catch(() => {
    console.error("Напоминания преподавателям не поставлены в очередь.");
    return 0;
  });
  await queueReviewNotices().catch(() => {
    console.error("Письмо о проверке не поставлено в очередь.");
    return 0;
  });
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

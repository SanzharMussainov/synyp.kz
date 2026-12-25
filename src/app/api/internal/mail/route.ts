import { createHash, timingSafeEqual } from "node:crypto";
import { sendPendingMail } from "@/modules/notifications/outbox";
import { queueTeacherReminders } from "@/modules/applications/reminders";
import { queueReviewNotices } from "@/modules/admin/review-notices";
export async function POST(request: Request) {
  const key = process.env.MAIL_WORKER_SECRET;
  const hash = (s: string) => createHash("sha256").update(s).digest();
  if (
    !key ||
    key.length < 32 ||
    !timingSafeEqual(
      hash(request.headers.get("authorization") || ""),
      hash("Bearer " + key),
    )
  )
    return new Response(null, { status: 404 });
  // Reminders about unanswered applications ride on the same minute timer; a failure
  // there must not stop the delivery of the queue.
  await queueTeacherReminders().catch(() => {
    console.error("Напоминания преподавателям не поставлены в очередь.");
    return 0;
  });
  await queueReviewNotices().catch(() => {
    console.error("Письмо о проверке не поставлено в очередь.");
    return 0;
  });
  try {
    return Response.json(
      { sent: await sendPendingMail() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return new Response(null, { status: 503 });
  }
}

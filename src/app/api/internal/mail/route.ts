import { createHash, timingSafeEqual } from "node:crypto";
import { sendPendingMail } from "@/modules/notifications/outbox";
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
  try {
    return Response.json(
      { sent: await sendPendingMail() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return new Response(null, { status: 503 });
  }
}

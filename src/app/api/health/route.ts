import { db } from "@/lib/db";
import { settings } from "@/modules/auth/settings";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    settings();
    await db.$queryRaw`SELECT "key" FROM "CommissionPolicy" LIMIT 1`;
    return Response.json(
      { ready: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { ready: false },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}

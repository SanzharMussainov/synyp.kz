import { db } from "@/lib/db";
import {
  MIGRATION_STATUS_SQL,
  describeSchemaReport,
  evaluateSchema,
  type MigrationRow,
} from "@/lib/schema-compat";
import { settings } from "@/modules/auth/settings";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };
let lastLog = 0;
// Details go to the server log only, at most once a minute; clients see ready=false.
function logOnce(message: string) {
  const now = Date.now();
  if (now - lastLog < 60_000) return;
  lastLog = now;
  console.error(message);
}

export async function GET() {
  try {
    settings();
    await db.$queryRaw`SELECT "key" FROM "CommissionPolicy" LIMIT 1`;
    // Read-only: compares applied migrations with this build; never migrates.
    const report = evaluateSchema(
      await db.$queryRawUnsafe<MigrationRow[]>(MIGRATION_STATUS_SQL),
    );
    if (report.compatible)
      return Response.json({ ready: true }, { headers: noStore });
    logOnce(
      `Readiness: схема БД несовместима с этой версией (${describeSchemaReport(report)}). Миграции автоматически не применяются; подробности — npm run db:schema-check.`,
    );
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    logOnce(
      `Readiness: проверка не выполнена (${typeof code === "string" ? code : "error"}).`,
    );
  }
  return Response.json({ ready: false }, { status: 503, headers: noStore });
}

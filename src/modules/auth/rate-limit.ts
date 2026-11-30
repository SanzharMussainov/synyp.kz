import { createHmac } from "node:crypto";
import { db } from "@/lib/db";
import { settings } from "./settings";
import { DomainError } from "./errors";

export async function limit(
  scope: string,
  value: string,
  max = 5,
  seconds = 900,
) {
  const key = createHmac("sha256", settings().secret)
    .update(`${scope}:${value}`)
    .digest("hex");
  const now = new Date();
  const expires = new Date(now.getTime() + seconds * 1000);
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimitBucket" ("key", "count", "expiresAt") VALUES (${key}, 1, ${expires})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimitBucket"."expiresAt" <= ${now} THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
      "expiresAt" = CASE WHEN "RateLimitBucket"."expiresAt" <= ${now} THEN ${expires} ELSE "RateLimitBucket"."expiresAt" END
    RETURNING "count"`;
  if ((rows[0]?.count ?? max + 1) > max)
    throw new DomainError(
      429,
      `Слишком много запросов. Повторите через ${seconds >= 3600 ? `${Math.round(seconds / 3600)} ч` : `${Math.round(seconds / 60)} минут`}.`,
    );
}

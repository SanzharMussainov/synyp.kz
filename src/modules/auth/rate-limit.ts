import { createHmac } from "node:crypto";
import { db } from "@/lib/db";
import { settings } from "./settings";
import { DomainError } from "./errors";
import { clientIp } from "./client-ip";

// Текст ответа — ключ словаря (сообщения API переводятся по нему, docs/I18N.md), поэтому
// сроки — из списка используемых окон, для прочих — «позже».
const retryText: Record<number, string> = {
  60: "Слишком много запросов. Повторите через минуту.",
  900: "Слишком много запросов. Повторите через 15 минут.",
  86400: "Слишком много запросов. Повторите через 24 ч.",
};

/**
 * Лимит формы, открытой без входа (вход, регистрация, гостевая заявка). С адресом
 * клиента от прокси (client-ip.ts) — свой бюджет у каждого адреса и общий потолок сайта
 * выше: один клиент больше не может исчерпать лимит для всех. Сначала проверяется
 * адрес, поэтому запросы сверх его бюджета потолок не расходуют. Без адреса — как
 * раньше, один общий бюджет `shared`.
 */
export async function clientLimit(
  headers: Headers,
  scope: string,
  budget: { perClient: number; ceiling: number; shared: number },
  seconds = 900,
) {
  const ip = clientIp(headers);
  if (!ip) return limit(scope, "all", budget.shared, seconds);
  await limit(`${scope}-client`, ip, budget.perClient, seconds);
  await limit(`${scope}-ceiling`, "all", budget.ceiling, seconds);
}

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
      retryText[seconds] ?? "Слишком много запросов. Повторите позже.",
    );
}

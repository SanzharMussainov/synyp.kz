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

/** Неудачных попыток входа за 15 минут: с одного адреса на аккаунт (или всего без адреса). */
export const LOGIN_ATTEMPTS = 5;
/** Потолок неудачных попыток на аккаунт со всех адресов за 15 минут. */
export const LOGIN_ACCOUNT_CEILING = 30;

/**
 * Лимит входа по email (решение владельца от 4 декабря 2026 года). С адресом клиента от
 * прокси — LOGIN_ATTEMPTS попыток на пару «аккаунт + адрес» и общий потолок аккаунта
 * LOGIN_ACCOUNT_CEILING: посторонний с одного адреса больше не закрывает вход владельцу
 * аккаунта, а подбор пароля с многих адресов всё равно ограничен потолком. Пара
 * проверяется первой, поэтому попытки сверх её бюджета потолок не расходуют. Без адреса
 * (локальный запуск) — LOGIN_ATTEMPTS на email, как раньше.
 *
 * Попытка резервируется до проверки пароля атомарно: параллельные запросы не обходят
 * лимит. Успешный вход возвращает её (`succeeded`), поэтому считаются только неудачные.
 * Отказ потолка тоже возвращает попытку пары: пароль не проверялся, и владелец, пока
 * потолок исчерпан чужими попытками, не тратит свой бюджет. Возврат, который не удался,
 * вход не отменяет: попытка просто остаётся засчитанной.
 */
export async function loginLimit(headers: Headers, email: string) {
  const ip = clientIp(headers);
  const release = async (keys: string[]) => {
    try {
      for (const key of keys)
        await db.$executeRaw`
          UPDATE "RateLimitBucket" SET "count" = "count" - 1
          WHERE "key" = ${key} AND "count" > 0 AND "expiresAt" > ${new Date()}`;
    } catch {
      // Ошибка возврата не должна ни отменить успешный вход, ни скрыть отказ потолка.
    }
  };
  let keys: string[];
  if (ip) {
    const pair = await limit(
      "login-client",
      JSON.stringify([ip, email]),
      LOGIN_ATTEMPTS,
    );
    try {
      keys = [pair, await limit("login-ceiling", email, LOGIN_ACCOUNT_CEILING)];
    } catch (error) {
      await release([pair]);
      throw error;
    }
  } else keys = [await limit("login", email, LOGIN_ATTEMPTS)];
  return { succeeded: () => release(keys) };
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
  return key;
}

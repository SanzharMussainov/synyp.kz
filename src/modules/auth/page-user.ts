import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentUser } from "./service";
import { safeReturnPath } from "@/lib/return-path";
import { getLocale } from "@/i18n/server";
import { withLocale } from "@/i18n/paths";
/**
 * Пользователь текущего запроса. Сессия хранится только в БД (cookieCache выключен),
 * поэтому шапка, layout кабинета и страница без кеша проверяли её по 2–4 раза за
 * запрос. React cache() держит результат до конца одного запроса: вход и выход идут
 * через API, а не внутри отрисовки страницы.
 */
export const requestUser = cache(async () => currentUser(await headers()));
export async function pageUser() {
  const requestHeaders = await headers();
  const user = await requestUser();
  if (!user) {
    const back = safeReturnPath(requestHeaders.get("x-synyp-path"));
    // Вход на том же языке; путь возврата уже содержит /kk, если он был.
    const login = withLocale("/login", await getLocale());
    redirect(back ? `${login}?next=${encodeURIComponent(back)}` : login);
  }
  return user;
}

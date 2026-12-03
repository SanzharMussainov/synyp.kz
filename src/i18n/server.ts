import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { i18n, LOCALE_HEADER, type Locale } from "./locale";

// Язык запроса для серверных компонентов: его ставит src/proxy.ts (клиентский заголовок
// с тем же именем всегда перезаписывается).
export async function getLocale(): Promise<Locale> {
  try {
    return (await headers()).get(LOCALE_HEADER) === "kk" ? "kk" : "ru";
  } catch (error) {
    // Служебные исключения Next.js (например, отказ от статической сборки) — дальше:
    // иначе страница собралась бы заранее на одном языке.
    unstable_rethrow(error);
    // Вне запроса (скрипты, тесты) — основной язык.
    return "ru";
  }
}

/** const { t, lp, locale } = await getI18n(); */
export async function getI18n() {
  return i18n(await getLocale());
}

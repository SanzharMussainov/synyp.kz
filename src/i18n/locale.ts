import { kk } from "./kk";
import { kkClient } from "./kk/client";
import { LANG_HINT, makeI18n, type I18n, type Vars } from "./core";
import type { Locale } from "./paths";
export * from "./paths";
export { msg, LANG_HINT, type I18n, type Vars } from "./core";

// Весь словарь: серверные компоненты, обработчики API и картинки превью. Строки
// клиентских компонентов (kk/client.ts) сервер тоже видит. Этот модуль не подключать
// в клиентские компоненты и в модули, которые они импортируют: словарь попадёт в
// браузер (docs/I18N.md).
const dictionary: Readonly<Record<string, string>> = { ...kkClient, ...kk };

/** Перевод одной строки: ключ — русская фраза; нет перевода — русский текст. */
export function translate(locale: Locale, text: string, vars?: Vars) {
  return makeI18n(locale, dictionary).t(text, vars);
}

export function i18n(locale: Locale): I18n {
  return makeI18n(locale, dictionary);
}

/** Язык ответа API: формы передают его заголовком LANG_HINT. */
export function requestLocale(request: Request): Locale {
  return request.headers.get(LANG_HINT) === "kk" ? "kk" : "ru";
}

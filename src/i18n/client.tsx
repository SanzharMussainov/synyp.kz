"use client";
import { createContext, useContext } from "react";
import { makeI18n, type Dictionary } from "./core";
import type { Locale } from "./paths";

// Язык для клиентских компонентов: корневой layout передаёт его из заголовка запроса.
// Словарь здесь только клиентский (kk/client.ts), и его тоже передаёт layout — только на
// /kk. Модуль его не импортирует, иначе словарь попадал в общий JS каждой русской
// страницы. Данные из базы и подписи из других модулей сервер переводит сам и
// передаёт готовым текстом.
const empty: Dictionary = {};
const I18nContext = createContext<{ locale: Locale; dictionary: Dictionary }>({
  locale: "ru",
  dictionary: empty,
});

export function I18nProvider({
  locale,
  dictionary = empty,
  children,
}: {
  locale: Locale;
  /** Клиентский словарь (kkClient) — только для kk. */
  dictionary?: Dictionary;
  children: React.ReactNode;
}) {
  return <I18nContext value={{ locale, dictionary }}>{children}</I18nContext>;
}

/** const { t, tn, lp, locale } = useI18n(); */
export function useI18n() {
  const { locale, dictionary } = useContext(I18nContext);
  return makeI18n(locale, dictionary);
}

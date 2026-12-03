"use client";
import { createContext, useContext } from "react";
import { makeI18n } from "./core";
import { kkClient } from "./kk/client";
import type { Locale } from "./paths";

// Язык для клиентских компонентов: корневой layout передаёт его из заголовка запроса.
// Словарь здесь только клиентский (kk/client.ts): данные из базы и подписи из других
// модулей сервер переводит сам и передаёт готовым текстом.
const LocaleContext = createContext<Locale>("ru");

export function I18nProvider({
  locale,
  children,
}: {
  locale: Locale;
  children: React.ReactNode;
}) {
  return <LocaleContext value={locale}>{children}</LocaleContext>;
}

/** const { t, tn, lp, locale } = useI18n(); */
export function useI18n() {
  return makeI18n(useContext(LocaleContext), kkClient);
}

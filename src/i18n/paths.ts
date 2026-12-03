// Языки сайта и адреса (решение владельца от 3 декабря 2026 года). Русский — основной,
// адреса без префикса; казахский — те же страницы под /kk: next.config.ts переписывает
// /kk/... на обычный маршрут, src/proxy.ts передаёт язык заголовком. Модуль без
// словаря — его подключают proxy и клиентские компоненты.
export const locales = ["ru", "kk"] as const;
export type Locale = (typeof locales)[number];
export const LOCALE_HEADER = "x-synyp-locale";
export const KK_PREFIX = "/kk";

/** /kk/groups → { kk, /groups }; остальное — русский. */
export function splitLocale(pathname: string): {
  locale: Locale;
  path: string;
} {
  if (pathname === KK_PREFIX || pathname.startsWith(KK_PREFIX + "/"))
    return { locale: "kk", path: pathname.slice(KK_PREFIX.length) || "/" };
  return { locale: "ru", path: pathname };
}

/** "/groups?x=1#a" → ["/groups", "?x=1#a"]: путь и всё, что после первого ? или #. */
function cut(href: string): [string, string] {
  const at = href.search(/[?#]/);
  return at === -1 ? [href, ""] : [href.slice(0, at), href.slice(at)];
}

/**
 * Внутренний адрес на нужном языке: /groups → /kk/groups, /?x=1 → /kk?x=1.
 * Внешние адреса, /api, /_next и уже казахские адреса не меняются.
 */
export function withLocale(href: string, locale: Locale) {
  if (locale === "ru" || !href.startsWith("/") || href.startsWith("//"))
    return href;
  const [path, rest] = cut(href);
  if (
    path === "/api" ||
    path.startsWith("/api/") ||
    path.startsWith("/_next/") ||
    splitLocale(path).locale === "kk"
  )
    return href;
  return (path === "/" ? KK_PREFIX : KK_PREFIX + path) + rest;
}

/** Тот же адрес на другом языке: /kk/groups?x=1 ↔ /groups?x=1. */
export function switchLocale(href: string, to: Locale) {
  const [path, rest] = cut(href);
  const target = splitLocale(path).path;
  // /kk//evil.example → //evil.example был бы ссылкой на чужой сайт: только главная.
  if (target.startsWith("//") || target.startsWith("/\\"))
    return withLocale("/", to);
  return withLocale(target, to) + rest;
}

import { splitLocale } from "@/i18n/paths";
// Адрес возврата после входа: только путь этого сайта, без протокола и хоста.
// «//host» и «/\host» браузер понимает как другой сайт, поэтому они отклоняются.
export function safeReturnPath(value: string | null | undefined) {
  if (!value || value.length > 512) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  // Обратная косая черта и управляющие символы (включая перевод строки).
  if ([...value].some((c) => c === "\\" || c.charCodeAt(0) < 32)) return null;
  // Страницы входа — и на казахском (/kk/login): иначе после входа снова вход.
  const path = splitLocale(value.split(/[?#]/)[0]!).path;
  if (["/login", "/register", "/logout"].includes(path)) return null;
  return value;
}
// Адрес возврата после регистрации. Он попадает в письмо, поэтому только страница
// группы или заявки (и на казахском), без параметров — а не любой адрес сайта.
export function registrationReturnPath(value: unknown) {
  return typeof value === "string" &&
    /^(?:\/kk)?\/(?:groups|parent\/apply)\/[a-z0-9-]{1,120}$/.test(value)
    ? value
    : null;
}

// Адрес возврата после входа: только путь этого сайта, без протокола и хоста.
// «//host» и «/\host» браузер понимает как другой сайт, поэтому они отклоняются.
export function safeReturnPath(value: string | null | undefined) {
  if (!value || value.length > 512) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  // Обратная косая черта и управляющие символы (включая перевод строки).
  if ([...value].some((c) => c === "\\" || c.charCodeAt(0) < 32)) return null;
  const path = value.split(/[?#]/)[0]!;
  if (["/login", "/register", "/logout"].includes(path)) return null;
  return value;
}

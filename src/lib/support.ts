/**
 * Публичный адрес поддержки из необязательной переменной SUPPORT_EMAIL.
 * Это не секрет: адрес показывается в сообщениях об ошибках и на странице «Помощь».
 */
export function supportEmail(): string | null {
  const value = process.env.SUPPORT_EMAIL?.trim() ?? "";
  return value.length <= 254 &&
    /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(value)
    ? value
    : null;
}

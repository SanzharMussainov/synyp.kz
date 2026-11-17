import { supportEmail } from "@/lib/support";
import { DomainError } from "./errors";
import { settings } from "./settings";

/**
 * Запрос пришёл не со страницы основного адреса сайта (заголовок Origin).
 * Основной адрес публичный, поэтому его можно показать: человек чаще всего
 * открыл сайт по другому имени (например, localhost вместо 127.0.0.1).
 */
export function originError() {
  return new DomainError(
    403,
    `Запрос отклонён: сайт открыт не по основному адресу. Откройте ${settings().origin} и повторите действие там.`,
  );
}

const otherAccount =
  "Действие доступно только владельцу записи или другой роли. Проверьте, что вы вошли в нужный аккаунт.";
const technical =
  "Это ошибка страницы, а не ваших данных: обновите страницу и повторите.";
const tooLarge = "Сократите текст или выберите файл меньшего размера.";
// Что делать при общих ошибках. Ошибки с собственным указанием («Укажите причину»,
// «Сначала сохраните черновик») остаются как есть.
const advice: Record<string, string> = {
  "Войдите в аккаунт.":
    "Сессия могла истечь: войдите снова и повторите действие.",
  "Доступ запрещён.": otherAccount,
  "Недостаточно прав доступа.": otherAccount,
  "Требуется подтверждение MFA.":
    "Введите код из приложения-аутентификатора на странице «Подтверждение администратора» и повторите действие.",
  "Требуется JSON.": technical,
  "Некорректный JSON.": technical,
  "Некорректный запрос.": technical,
  "Пустой запрос.": technical,
  "Запрос слишком большой.": tooLarge,
  "Превышен размер запроса.": tooLarge,
};

function contact() {
  const email = supportEmail();
  return email
    ? `Если ошибка повторяется, напишите на ${email}: что вы делали, адрес страницы и время ошибки.`
    : "Если ошибка повторяется, откройте страницу «Помощь».";
}

/** Текст ошибки для человека: что произошло и что делать дальше. */
export function describeError(status: number, message: string) {
  const parts = [message];
  const known = advice[message];
  if (known) parts.push(known);
  if (status >= 500 || known === technical) parts.push(contact());
  return parts.join(" ");
}

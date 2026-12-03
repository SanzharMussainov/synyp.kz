import { translate, type Locale } from "@/i18n/locale";
import { supportEmail } from "@/lib/support";
import { DomainError } from "./errors";
import { settings } from "./settings";

// Язык сообщений (docs/I18N.md, п. 9): обработчики ответов родителю передают язык
// формы; без него — русский, как у кабинета преподавателя, администрирования и финансов.
// Ключ словаря — русский текст, каждая часть переводится отдельно.

/**
 * Запрос пришёл не со страницы основного адреса сайта (заголовок Origin).
 * Основной адрес публичный, поэтому его можно показать: человек чаще всего
 * открыл сайт по другому имени (например, localhost вместо 127.0.0.1).
 */
export function originError(locale: Locale = "ru") {
  return new DomainError(
    403,
    translate(
      locale,
      "Запрос отклонён: сайт открыт не по основному адресу. Откройте {origin} и повторите действие там.",
      { origin: settings().origin },
    ),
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

function contact(locale: Locale) {
  const email = supportEmail();
  return email
    ? translate(
        locale,
        "Если ошибка повторяется, напишите на {email}: что вы делали, адрес страницы и время ошибки.",
        { email },
      )
    : translate(locale, "Если ошибка повторяется, откройте страницу «Помощь».");
}

/** Текст ошибки для человека: что произошло и что делать дальше. */
export function describeError(
  status: number,
  message: string,
  locale: Locale = "ru",
) {
  const known = advice[message];
  const parts = [message, ...(known ? [known] : [])].map((text) =>
    translate(locale, text),
  );
  if (status >= 500 || known === technical) parts.push(contact(locale));
  return parts.join(" ");
}

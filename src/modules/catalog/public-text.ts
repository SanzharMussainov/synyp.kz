// Дополнительная защита вывода; не заменяет ручную модерацию редакций.
export function publicText(value: string) {
  return value
    .replace(/[\w.+-]+@[\w.-]+\.[\p{L}]{2,}/gu, "[контакт скрыт]")
    .replace(
      /(?:https?:\/\/|www\.|(?:t\.me|wa\.me|telegram\.me|whatsapp\.com)\/)[^\s<]+/giu,
      "[ссылка скрыта]",
    )
    .replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, "[контакт скрыт]");
}

import { msg } from "@/i18n/core";

// Подписи переводятся при выводе: t(stateText[status]) (docs/I18N.md, п. 3).
export const stateText: Record<string, string> = {
  DRAFT: msg("Черновик"),
  PENDING_REVIEW: msg("На проверке"),
  PUBLISHED: msg("Опубликована"),
  APPROVED: msg("Одобрена"),
  REJECTED: msg("Нужны исправления"),
  PAUSED: msg("Набор приостановлен"),
  ARCHIVED: msg("В архиве"),
  SUPERSEDED: msg("Заменена новой редакцией"),
};
export const flagText: Record<string, string> = {
  EMAIL: msg("возможный email"),
  PHONE: msg("возможный телефон"),
  URL: msg("внешняя ссылка"),
  MESSENGER: msg("мессенджер"),
};

type Named = { id: string; name: string };
/** Справочники формы группы с названиями на языке страницы (переводит сервер). */
export function translatedOptions<
  O extends {
    subjects: (Named & { category?: { name: string } | null })[];
    levels: Named[];
    exams: Named[];
    cities: Named[];
    components?: (Named & { specification: string })[];
  },
>(options: O, t: (text: string) => string) {
  const name = <T extends Named>(item: T) => ({ ...item, name: t(item.name) });
  return {
    ...options,
    subjects: options.subjects.map((s) => ({
      ...name(s),
      category: s.category ? { name: t(s.category.name) } : undefined,
    })),
    levels: options.levels.map(name),
    exams: options.exams.map(name),
    cities: options.cities.map(name),
    components: options.components?.map((c) => ({
      ...name(c),
      specification: t(c.specification),
    })),
    // Язык преподавания хранится по-русски (как в справочнике); подпись — переведённая.
    languages: teachingLanguages.map((id) => ({ id, name: t(id) })),
  };
}
// i18n-ignore: значения хранятся в базе по-русски, на сайте переводятся справочником.
export const teachingLanguages = ["Русский", "Казахский", "Английский"];

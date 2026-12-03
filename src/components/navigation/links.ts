import { msg } from "@/i18n/core";
// Подписи — ключи перевода (docs/I18N.md): переводит тот, кто выводит, — t(label).
export type NavigationRole = "PARENT" | "TEACHER" | "ADMIN";
export const roleLabel = {
  PARENT: msg("Родитель"),
  TEACHER: msg("Преподаватель"),
  ADMIN: msg("Администратор"),
};
export const cabinetPath = {
  PARENT: "/parent",
  TEACHER: "/teacher",
  ADMIN: "/admin",
};
export const cabinetLabel = {
  PARENT: msg("Кабинет родителя"),
  TEACHER: msg("Кабинет преподавателя"),
  ADMIN: msg("Кабинет администратора"),
};
// Шапка: только каталог и вход в кабинет. Разделы кабинета — во вкладках
// внутри кабинета, профиль и выход — в меню аккаунта. Так одна и та же
// страница не повторяется в трёх меню сразу.
export function navigationLinks(role?: NavigationRole) {
  if (role)
    return [
      ["/groups", msg("Каталог занятий")],
      [cabinetPath[role], cabinetLabel[role]],
    ];
  return [
    ["/groups", msg("Каталог занятий")],
    ["/for-teachers", msg("Преподавателям")],
  ];
}
export type CabinetTab = {
  /** Адрес без языка: CabinetNav сам добавляет /kk к ссылке. */
  href: string;
  label: string;
  // Вложенные страницы, на которых вкладка тоже считается открытой.
  prefixes?: string[];
};
export const cabinetTabs: Record<NavigationRole, CabinetTab[]> = {
  TEACHER: [
    {
      href: "/teacher",
      label: msg("Мои группы"),
      prefixes: ["/teacher/groups"],
    },
    {
      href: "/teacher/applications",
      label: msg("Заявки и ученики"),
      prefixes: ["/teacher/applications"],
    },
    { href: "/teacher/finance", label: msg("Платежи Synyp") },
    { href: "/teacher/reviews", label: msg("Фото и отзывы") },
  ],
  PARENT: [
    {
      href: "/parent",
      label: msg("Мои заявки"),
      prefixes: ["/parent/applications", "/parent/apply"],
    },
    { href: "/parent/reviews", label: msg("Отзывы") },
  ],
  ADMIN: [
    { href: "/admin?section=groups", label: msg("Группы") },
    { href: "/admin?section=profiles", label: msg("Профили") },
    { href: "/admin?section=taxonomy", label: msg("Справочники") },
    { href: "/admin?section=users", label: msg("Пользователи") },
    { href: "/admin?section=deletions", label: msg("Удаление") },
    { href: "/admin?section=audit", label: msg("Аудит") },
    { href: "/admin?section=stats", label: msg("Статистика") },
    { href: "/admin/reviews", label: msg("Фото и отзывы") },
    { href: "/admin/finance", label: msg("Финансы") },
  ],
};
/** pathname — адрес без языка (splitLocale(...).path). */
export function isActiveTab(
  tab: CabinetTab,
  pathname: string,
  search: { get(name: string): string | null },
) {
  const [path, query] = tab.href.split("?");
  if (query) {
    const section = new URLSearchParams(query).get("section");
    return pathname === path && (search.get("section") || "groups") === section;
  }
  return (
    pathname === path ||
    (tab.prefixes ?? []).some(
      (prefix) => pathname === prefix || pathname.startsWith(prefix + "/"),
    )
  );
}

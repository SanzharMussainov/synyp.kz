export type NavigationRole = "PARENT" | "TEACHER" | "ADMIN";
export const roleLabel = {
  PARENT: "Родитель",
  TEACHER: "Преподаватель",
  ADMIN: "Администратор",
};
export const cabinetPath = {
  PARENT: "/parent",
  TEACHER: "/teacher",
  ADMIN: "/admin",
};
export const cabinetLabel = {
  PARENT: "Кабинет родителя",
  TEACHER: "Кабинет преподавателя",
  ADMIN: "Кабинет администратора",
};
// Шапка: только каталог и вход в кабинет. Разделы кабинета — во вкладках
// внутри кабинета, профиль и выход — в меню аккаунта. Так одна и та же
// страница не повторяется в трёх меню сразу.
export function navigationLinks(role?: NavigationRole) {
  if (role)
    return [
      ["/groups", "Каталог занятий"],
      [cabinetPath[role], cabinetLabel[role]],
    ];
  return [
    ["/groups", "Каталог занятий"],
    ["/for-teachers", "Преподавателям"],
  ];
}
export type CabinetTab = {
  href: string;
  label: string;
  // Вложенные страницы, на которых вкладка тоже считается открытой.
  prefixes?: string[];
};
export const cabinetTabs: Record<NavigationRole, CabinetTab[]> = {
  TEACHER: [
    { href: "/teacher", label: "Мои группы", prefixes: ["/teacher/groups"] },
    {
      href: "/teacher/applications",
      label: "Заявки и ученики",
      prefixes: ["/teacher/applications"],
    },
    { href: "/teacher/finance", label: "Платежи Synyp" },
    { href: "/teacher/reviews", label: "Фото и отзывы" },
  ],
  PARENT: [
    {
      href: "/parent",
      label: "Мои заявки",
      prefixes: ["/parent/applications", "/parent/apply"],
    },
    { href: "/parent/reviews", label: "Отзывы" },
  ],
  ADMIN: [
    { href: "/admin?section=groups", label: "Группы" },
    { href: "/admin?section=profiles", label: "Профили" },
    { href: "/admin?section=taxonomy", label: "Справочники" },
    { href: "/admin?section=users", label: "Пользователи" },
    { href: "/admin?section=deletions", label: "Удаление" },
    { href: "/admin?section=audit", label: "Аудит" },
    { href: "/admin?section=stats", label: "Статистика" },
    { href: "/admin/reviews", label: "Фото и отзывы" },
    { href: "/admin/finance", label: "Финансы" },
  ],
};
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

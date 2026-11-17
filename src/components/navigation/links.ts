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
export function navigationLinks(role?: NavigationRole) {
  if (role === "TEACHER")
    return [
      ["/groups", "Каталог"],
      ["/teacher", "Мои группы"],
      ["/teacher/applications", "Заявки и ученики"],
      ["/teacher/finance", "Мои платежи Synyp"],
      ["/teacher", "Кабинет преподавателя"],
    ];
  if (role === "PARENT")
    return [
      ["/groups", "Найти занятия"],
      ["/parent", "Мои заявки и занятия"],
      ["/parent?filter=students", "Мои группы"],
      ["/parent", "Кабинет родителя"],
    ];
  if (role === "ADMIN")
    return [
      ["/groups", "Каталог"],
      ["/admin?section=groups", "Модерация"],
      ["/admin?section=users", "Пользователи"],
      ["/admin/finance", "Финансы"],
      ["/admin", "Кабинет администратора"],
    ];
  return [
    ["/groups", "Каталог занятий"],
    ["/for-teachers", "Преподавателям"],
  ];
}

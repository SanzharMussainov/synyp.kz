import { expect, it } from "vitest";
import {
  cabinetTabs,
  isActiveTab,
  navigationLinks,
} from "../src/components/navigation/links";
import { safeReturnPath } from "../src/lib/return-path";
it("основное меню соответствует роли и защищает административные пункты", () => {
  for (const role of ["PARENT", "TEACHER"] as const) {
    expect(
      navigationLinks(role).some(([href]) => href!.startsWith("/admin")),
    ).toBe(false);
    expect(cabinetTabs[role].some((t) => t.href.startsWith("/admin"))).toBe(
      false,
    );
  }
  expect(cabinetTabs.TEACHER.some((t) => t.href === "/teacher/finance")).toBe(
    true,
  );
  expect(cabinetTabs.ADMIN.some((t) => t.href === "/admin/finance")).toBe(true);
  // Гость видит каталог и страницу для преподавателей, без кабинетов.
  expect(navigationLinks().map(([href]) => href)).toEqual([
    "/groups",
    "/for-teachers",
  ]);
});
it("в меню нет повторяющихся адресов", () => {
  for (const role of ["PARENT", "TEACHER", "ADMIN"] as const) {
    const header = navigationLinks(role).map(([href]) => href);
    expect(new Set(header).size).toBe(header.length);
    expect(header).toEqual(["/groups", `/${role.toLowerCase()}`]);
    const tabs = cabinetTabs[role].map((t) => t.href);
    expect(new Set(tabs).size).toBe(tabs.length);
    expect(tabs).not.toContain("/account");
    expect(tabs).not.toContain("/groups");
  }
});
it("активная вкладка кабинета определяется по адресу", () => {
  const none = new URLSearchParams();
  const active = (
    role: "PARENT" | "TEACHER" | "ADMIN",
    path: string,
    q = none,
  ) =>
    cabinetTabs[role]
      .filter((t) => isActiveTab(t, path, q))
      .map((t) => t.label);
  expect(active("TEACHER", "/teacher")).toEqual(["Мои группы"]);
  expect(active("TEACHER", "/teacher/groups/new")).toEqual(["Мои группы"]);
  expect(active("TEACHER", "/teacher/applications/abc")).toEqual([
    "Заявки и ученики",
  ]);
  expect(active("PARENT", "/parent/apply/demo")).toEqual(["Мои заявки"]);
  expect(active("ADMIN", "/admin")).toEqual(["Группы"]);
  expect(
    active("ADMIN", "/admin", new URLSearchParams("section=users")),
  ).toEqual(["Пользователи"]);
  expect(active("ADMIN", "/admin/finance")).toEqual(["Финансы"]);
});
it("после входа возвращает только на страницы этого сайта", () => {
  expect(safeReturnPath("/parent/apply/demo-lesson")).toBe(
    "/parent/apply/demo-lesson",
  );
  expect(safeReturnPath("/teacher/applications?filter=new")).toBe(
    "/teacher/applications?filter=new",
  );
  for (const bad of [
    null,
    "",
    "https://example.test/",
    "//example.test",
    "/\\example.test",
    "/ok\nSet-Cookie",
    "javascript:alert(1)",
    "/login?next=/teacher",
  ])
    expect(safeReturnPath(bad)).toBeNull();
});

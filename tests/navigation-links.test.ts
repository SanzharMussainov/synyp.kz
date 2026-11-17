import { expect, it } from "vitest";
import { navigationLinks } from "../src/components/navigation/links";
it("основное меню соответствует роли и защищает административные пункты", () => {
  for (const role of ["PARENT", "TEACHER"] as const)
    expect(
      navigationLinks(role).some(([href]) => href!.startsWith("/admin")),
    ).toBe(false);
  expect(
    navigationLinks("TEACHER").some(([href]) => href === "/teacher/finance"),
  ).toBe(true);
  expect(
    navigationLinks("ADMIN").some(([href]) => href === "/admin/finance"),
  ).toBe(true);
  expect(
    navigationLinks("PARENT").some(
      ([href]) => href === "/parent?filter=students",
    ),
  ).toBe(true);
  // Гость видит каталог и страницу для преподавателей, без кабинетов.
  expect(navigationLinks().map(([href]) => href)).toEqual([
    "/groups",
    "/for-teachers",
  ]);
});

import { expect, it } from "vitest";
import {
  isTrackingParam,
  parseFilters,
  withoutTracking,
} from "@/modules/catalog/filters";

// Рекламные ссылки и ссылки из соцсетей приходят с метками: каталог и страницы
// предметов, городов и преподавателей не должны считать их ошибкой.
it("метки рекламы не делают фильтры неверными, неизвестные параметры — делают", () => {
  const f = parseFilters({
    subject: "english",
    utm_source: "instagram",
    utm_campaign: "launch",
    fbclid: "abc",
    gclid: "def",
    yclid: "123",
  });
  expect(f.invalid).toBe(false);
  expect(f.subject).toBe("english");
  // Повтор метки (массив) тоже не ошибка, повтор фильтра — ошибка.
  expect(parseFilters({ utm_source: ["a", "b"] }).invalid).toBe(false);
  expect(parseFilters({ subject: ["a", "b"] }).invalid).toBe(true);
  expect(parseFilters({ foo: "1" }).invalid).toBe(true);
  expect(
    withoutTracking({ page: "2", utm_medium: "cpc", ysclid: "x" }),
  ).toEqual({ page: "2" });
  expect(isTrackingParam("UTM_Source")).toBe(true);
  expect(isTrackingParam("utm")).toBe(false);
  expect(isTrackingParam("page")).toBe(false);
});

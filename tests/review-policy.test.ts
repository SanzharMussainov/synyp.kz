import { expect, it } from "vitest";
import {
  displayRating,
  reviewDraft,
  reviewOpensAt,
} from "../src/modules/reviews/policy";

const valid = {
  stars: 1,
  text: "Объяснения показались слишком быстрыми.",
  lessonConfirmed: true,
};
it("принимает отрицательную оценку и не требует публичного имени", () => {
  expect(reviewDraft.parse(valid)).toMatchObject({ stars: 1, author: "" });
});
it.each([
  { stars: 0 },
  { stars: 6 },
  { stars: 2.5 },
  { lessonConfirmed: false },
  { text: "<script>alert('x')</script>" },
  { author: "parent@example.test" },
  { text: "Коротко" },
])("отклоняет недопустимые поля %j", (fields) => {
  expect(reviewDraft.safeParse({ ...valid, ...fields }).success).toBe(false);
});
it("открывает окно через 14 дней от достоверного занятия или зачисления", () => {
  const start = new Date("2026-01-01T12:00:00Z");
  expect(reviewOpensAt(start, null).toISOString()).toBe(
    "2026-01-15T12:00:00.000Z",
  );
  expect(
    reviewOpensAt(start, new Date("2026-01-03T12:00:00Z")).toISOString(),
  ).toBe("2026-01-17T12:00:00.000Z");
});
it("округляет только для вывода, различает отсутствие голосов и оценку", () => {
  expect(displayRating(19, 4)).toBe("4,8 / 5");
  expect(displayRating(0, 0)).toBe("Пока нет отзывов");
});

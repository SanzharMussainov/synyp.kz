import { z } from "zod";
import { contactFlags } from "../teaching/contacts";

const safeText = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine(
      (value) => !/[<>]/u.test(value) && contactFlags(value).length === 0,
      "Уберите разметку, ссылки и контакты.",
    );

export const reviewDraft = z
  .object({
    stars: z.number().int().min(1).max(5),
    text: safeText(20, 1500),
    author: safeText(0, 50).default(""),
    lessonConfirmed: z.literal(true),
  })
  .strict();

export const teacherReply = safeText(1, 1500);

// Dates must come from the approved enrollment and its conducted lessons.
export function reviewOpensAt(enrollmentStart: Date, firstLesson: Date | null) {
  const start = firstLesson ?? enrollmentStart;
  return new Date(start.getTime() + 14 * 24 * 60 * 60 * 1000);
}

// Keep integer totals; round only for presentation.
export function displayRating(sum: number, count: number) {
  if (!count) return "Пока нет отзывов";
  const value = new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: 1,
  }).format(sum / count);
  return value + " / 5";
}

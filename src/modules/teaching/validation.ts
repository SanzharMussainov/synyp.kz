import { z } from "zod";
import { tiyn } from "@/modules/catalog/filters";
import { format, msg, type Vars } from "@/i18n/core";
const id = z.string().uuid();
const optionalId = z.union([id, z.literal("")]).transform((v) => v || null);
const minute = z.number().int().min(0).max(1440);
export const scheduleSchema = z
  .array(
    z
      .object({
        weekday: z.number().int().min(1).max(7),
        startMinute: minute,
        endMinute: minute,
      })
      .strict(),
  )
  .min(1)
  .max(21)
  .superRefine((slots, ctx) => {
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i]!;
      if (slot.endMinute <= slot.startMinute)
        ctx.addIssue({
          code: "custom",
          // i18n-ignore: текст zod не показывается — сообщение строит groupFieldErrors.
          message: "Время окончания должно быть позже начала.",
        });
      for (const other of slots.slice(i + 1))
        if (
          other.weekday === slot.weekday &&
          slot.startMinute < other.endMinute &&
          other.startMinute < slot.endMinute
        )
          ctx.addIssue({
            code: "custom",
            // i18n-ignore: текст zod не показывается — сообщение строит groupFieldErrors.
            message: "Занятия в расписании пересекаются.",
          });
    }
  });
export const groupSchema = z
  .object({
    title: z.string().trim().min(5).max(120),
    description: z.string().trim().min(40).max(8000),
    subjectId: id,
    levelId: optionalId,
    examId: optionalId,
    examComponentId: optionalId.optional().transform((v) => v || null),
    format: z.enum(["ONLINE", "OFFLINE"]),
    cityId: optionalId,
    venue: z.string().trim().max(200),
    teachingLanguage: z.string().trim().min(2).max(50),
    timezone: z.enum([
      "Asia/Almaty",
      "Asia/Qyzylorda",
      "Asia/Aqtobe",
      "Asia/Aqtau",
      "Asia/Atyrau",
      "Asia/Oral",
      "Asia/Qostanay",
    ]),
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((v) => {
        const d = new Date(v + "T00:00:00Z");
        return (
          !isNaN(d.getTime()) &&
          d.toISOString().slice(0, 10) === v &&
          v >= "2020-01-01" &&
          v <= "2100-12-31"
        );
      }),
    lessonPrice: z
      .string()
      .refine((v) => (tiyn(v) ?? 0n) > 0n)
      .optional(),
    monthlyPrice: z.string().refine((v) => tiyn(v) !== null),
    capacity: z.number().int().min(1).max(1000),
    // Первое занятие бесплатно: условие группы, проходит модерацию вместе с редакцией.
    trialLesson: z.boolean().default(false),
    schedule: scheduleSchema,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.examComponentId && !v.examId)
      ctx.addIssue({
        code: "custom",
        path: ["examId"],
        // i18n-ignore: текст zod не показывается — сообщение строит groupFieldErrors.
        message: "Выберите экзамен для раздела.",
      });
    if (v.format === "OFFLINE" && !v.cityId)
      ctx.addIssue({
        code: "custom",
        path: ["cityId"],
        // i18n-ignore: текст zod не показывается — сообщение строит groupFieldErrors.
        message: "Для офлайн-занятий выберите город.",
      });
    if (v.format === "ONLINE" && (v.cityId || v.venue))
      ctx.addIssue({
        code: "custom",
        path: ["venue"],
        // i18n-ignore: текст zod не показывается — сообщение строит groupFieldErrors.
        message: "Для онлайн-занятий город и место не указываются.",
      });
  });
export type GroupInput = z.input<typeof groupSchema>;
// Подписи полей переводятся при выводе (docs/I18N.md, п. 3). Функцию вызывают и форма в
// браузере, и обработчик API, поэтому фразы лежат в клиентском словаре.
const fieldNames: Record<string, string> = {
  title: msg("название (5–120 символов)"),
  description: msg("описание (40–8000 символов)"),
  subjectId: msg("предмет"),
  levelId: msg("класс или уровень"),
  examId: msg("экзамен"),
  examComponentId: msg("раздел экзамена"),
  format: msg("формат"),
  cityId: msg("город"),
  venue: msg("место занятий"),
  teachingLanguage: msg("язык преподавания"),
  timezone: msg("часовой пояс"),
  startDate: msg("дата начала"),
  lessonPrice: msg("цена занятия больше нуля"),
  monthlyPrice: msg("стоимость в месяц"),
  capacity: msg("вместимость (1–1000)"),
  schedule: msg("расписание: время окончания позже начала, без пересечений"),
};
export function groupFieldErrors(
  issues: { path: PropertyKey[] }[],
  t: (text: string, vars?: Vars) => string = format,
) {
  const fields = [
    ...new Set(
      issues.map((issue) =>
        t(
          fieldNames[String(issue.path.find((p) => p !== "data"))] ||
            msg("данные формы"),
        ),
      ),
    ),
  ];
  return t("Проверьте поля: {fields}.", { fields: fields.join("; ") });
}
export const profileSchema = z
  .object({
    displayName: z.string().trim().min(2).max(100),
    biography: z.string().trim().min(40).max(5000),
  })
  .strict();
export const commandSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("suggest-level"),
      name: z
        .string()
        .trim()
        .min(2)
        .max(100)
        .transform((value) => value.replace(/\s+/g, " ")),
    })
    .strict(),
  z.object({ action: z.literal("create"), data: groupSchema }).strict(),
  z
    .object({
      action: z.literal("save"),
      id,
      version: z.number().int().min(0),
      data: groupSchema,
    })
    .strict(),
  z
    .object({
      action: z.enum(["submit", "pause", "resume", "archive"]),
      id,
      version: z.number().int().min(0),
    })
    .strict(),
  z
    .object({
      action: z.literal("seats"),
      id,
      version: z.number().int().min(0),
      seats: z.number().int().min(0).max(1000),
    })
    .strict(),
  z
    .object({
      action: z.literal("profile-save"),
      version: z.number().int().min(0),
      data: profileSchema,
    })
    .strict(),
  z
    .object({
      action: z.literal("profile-submit"),
      version: z.number().int().min(0),
    })
    .strict(),
]);

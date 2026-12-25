import { phoneSchema } from "./phone";
import { z } from "zod";
// Адрес возврата проверяет registrationReturnPath; чужой адрес не ошибка — его просто нет.
const nextSchema = z.string().max(512).optional();
export const emailSchema = z.string().trim().toLowerCase().email().max(254);
export const passwordSchema = z.string().min(12).max(128);
export const registerSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    role: z.enum(["PARENT", "TEACHER"]),
    displayName: z
      .string()
      .trim()
      .max(80, "Имя должно содержать не больше 80 символов.")
      .optional(),
    consent: z.literal(true),
    next: nextSchema,
  })
  .strict()
  .refine(
    (data) =>
      (data.role !== "TEACHER" && !data.displayName) ||
      (data.displayName?.length ?? 0) >= 2,
    {
      path: ["displayName"],
      message:
        "Укажите имя взрослого от 2 до 80 символов. Русские и казахские буквы поддерживаются.",
    },
  );
export const loginSchema = z
  .object({ email: emailSchema, password: z.string().min(1).max(128) })
  .strict();
export const emailRequestSchema = z
  .object({ email: emailSchema, next: nextSchema })
  .strict();
export const tokenSchema = z
  .object({ token: z.string().regex(/^[a-f0-9]{64}$/) })
  .strict();
export const resetSchema = tokenSchema.extend({ password: passwordSchema });
export const profileSchema = z
  .object({
    displayName: z.string().trim().min(2).max(80).optional(),
    phone: phoneSchema,
    city: z.string().trim().max(80),
  })
  .strict();

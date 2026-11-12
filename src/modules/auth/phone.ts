import { z } from "zod";
export const phoneSchema = z
  .string()
  .trim()
  .max(30)
  .regex(
    /^[+\d ()-]*$/,
    "Укажите номер в международном формате, например +7 700 000 00 00.",
  )
  .transform((value) => value.replace(/[ ()-]/g, ""))
  .refine(
    (value) => value === "" || /^\+[1-9]\d{7,14}$/.test(value),
    "Укажите полный номер с кодом страны, например +7 700 000 00 00.",
  );
export function hasContactPhone(value: string | null | undefined) {
  const parsed = phoneSchema.safeParse(value ?? "");
  return parsed.success && parsed.data !== "";
}

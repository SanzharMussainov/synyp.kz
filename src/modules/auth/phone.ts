import { z } from "zod";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
const message =
  "Укажите полный телефон: +7 или 8 и ещё 10 цифр (например, +7 7XX XXX XX XX) либо международный номер с +.";
/** E.164; implicit country/trunk prefix is accepted only for a verified KZ number. */
export function normalizePhone(input: string): string | null {
  const text = input.trim();
  if (!text) return "";
  if (text.length > 50 || !/^[+\d ()-]+$/.test(text)) return null;
  const compact = text.replace(/[ ()-]/g, "");
  if (compact.startsWith("+")) {
    if (!/^\+[1-9]\d{7,14}$/.test(compact)) return null;
    const phone = parsePhoneNumberFromString(compact, { extract: false });
    return phone?.isValid() ? phone.number : null;
  }
  if (!/^[78]\d{10}$/.test(compact)) return null;
  const phone = parsePhoneNumberFromString("+7" + compact.slice(1));
  return phone?.isValid() && phone.country === "KZ" ? phone.number : null;
}
export function formatPhone(input: string): string {
  const normalized = normalizePhone(input);
  if (!normalized) return input;
  const phone = parsePhoneNumberFromString(normalized)!;
  return phone.country === "KZ"
    ? "+7 " + normalized.slice(2)
    : phone.formatInternational();
}
export const phoneSchema = z.string().transform((value, ctx) => {
  const phone = normalizePhone(value);
  if (phone === null) {
    ctx.addIssue({ code: "custom", message });
    return z.NEVER;
  }
  return phone;
});
export function hasContactPhone(value: string | null | undefined) {
  const parsed = phoneSchema.safeParse(value ?? "");
  return parsed.success && parsed.data !== "";
}

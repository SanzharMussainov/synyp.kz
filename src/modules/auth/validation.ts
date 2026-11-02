import { z } from "zod";
export const emailSchema = z.string().trim().toLowerCase().email().max(254);
export const passwordSchema = z.string().min(12).max(128);
export const registerSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    role: z.enum(["PARENT", "TEACHER"]),
    displayName: z.string().trim().max(80).optional(),
    consent: z.literal(true),
  })
  .strict()
  .refine(
    (data) => data.role !== "TEACHER" || (data.displayName?.length ?? 0) >= 2,
  );
export const loginSchema = z
  .object({ email: emailSchema, password: z.string().min(1).max(128) })
  .strict();
export const emailRequestSchema = z.object({ email: emailSchema }).strict();
export const tokenSchema = z
  .object({ token: z.string().regex(/^[a-f0-9]{64}$/) })
  .strict();
export const resetSchema = tokenSchema.extend({ password: passwordSchema });
export const profileSchema = z
  .object({
    displayName: z.string().trim().min(2).max(80).optional(),
    phone: z
      .string()
      .trim()
      .max(30)
      .regex(/^[+\d ()-]*$/),
    city: z.string().trim().max(80),
  })
  .strict();

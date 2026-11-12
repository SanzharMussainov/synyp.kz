import { z } from "zod";
const id = z.string().uuid();
export const reasons = [
  "SCHEDULE_CHANGED",
  "NO_LONGER_NEEDED",
  "LEVEL_MISMATCH",
  "NO_SEATS",
  "COURSE_COMPLETED",
  "OTHER",
] as const;
const reason = z.enum(reasons);
export const applicationCommandSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("plan-first-lesson"),
      id,
      version: z.number().int().min(0),
      date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .refine((value) => {
          const parsed = new Date(value + "T00:00:00Z");
          return (
            Number.isFinite(parsed.getTime()) &&
            parsed.toISOString().slice(0, 10) === value
          );
        }),
    })
    .strict(),
  z
    .object({
      action: z.literal("apply"),
      groupId: id,
      revisionId: id,
      requestId: id,
      educationLevelId: z.union([id, z.literal("")]),
      contactConsent: z.literal(true),
    })
    .strict(),
  z
    .object({
      action: z.enum(["approve", "cancel-pending"]),
      id,
      version: z.number().int().min(0),
    })
    .strict(),
  z
    .object({
      action: z.enum([
        "reject",
        "request-cancellation",
        "confirm-cancellation",
        "complete",
      ]),
      id,
      version: z.number().int().min(0),
      reason,
    })
    .strict(),
]);

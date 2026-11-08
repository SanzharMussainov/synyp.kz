import { z } from "zod";
import { parseMoney } from "./calculation";
const id = z.string().uuid(),
  month = z.string().regex(/^(20\d\d)-(0[1-9]|1[0-2])$/);
const amount = z
  .string()
  .refine((v) => {
    try {
      return parseMoney(v) > 0n;
    } catch {
      return false;
    }
  })
  .transform((v) => parseMoney(v).toString());
export const reasons = [
  "PAYMENT_RECEIVED",
  "REFUND_TO_PARENT",
  "DECLARATION_ERROR",
  "VERIFIED",
  "NOT_CONFIRMED",
  "BANK_RECEIPT",
  "DUPLICATE_STATEMENT",
  "WRONG_PERIOD",
  "AMOUNT_DISAGREEMENT",
  "REVIEW_COMPLETED",
] as const;
const reason = z.enum(reasons),
  requestId = id;
export const financeSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("lesson"),
      requestId,
      enrollmentId: id,
      localDate: z.iso.date(),
      startTime: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
      amountKzt: amount,
      priceBasis: z
        .enum(["ENROLLMENT_TERMS", "WRITTEN_AGREEMENT"])
        .default("ENROLLMENT_TERMS"),
      status: z.enum(["PAID", "UNPAID", "CANCELLED"]),
    })
    .strict(),
  z
    .object({ action: z.literal("pay-lesson"), requestId, lessonId: id })
    .strict(),
  z
    .object({
      action: z.literal("declare"),
      requestId,
      enrollmentId: id,
      serviceMonth: month,
      amountKzt: amount,
      reason: z.literal("PAYMENT_RECEIVED"),
    })
    .strict(),
  z
    .object({
      action: z.literal("refund"),
      requestId,
      originalId: id,
      amountKzt: amount,
      reason: z.enum(["REFUND_TO_PARENT", "DECLARATION_ERROR"]),
    })
    .strict(),
  z
    .object({
      action: z.literal("review"),
      requestId,
      eventId: id,
      decision: z.enum(["APPROVED", "REJECTED"]),
      reason: z.enum(["VERIFIED", "NOT_CONFIRMED", "DECLARATION_ERROR"]),
    })
    .strict(),
  z
    .object({
      action: z.literal("week-revision"),
      requestId,
      relationshipId: id,
      decisionKey: z.string().regex(/^[0-9a-f]{64}$/),
      billedBeforeTiyn: z
        .string()
        .regex(/^-?\d{1,19}$/)
        .optional(),
      decision: z.enum(["APPROVED", "REJECTED"]),
      reason: z.enum([
        "LATE_DECLARATION_VERIFIED",
        "NOT_CONFIRMED",
        "DECLARATION_ERROR",
      ]),
    })
    .strict(),
  z
    .object({
      action: z.literal("issue"),
      requestId,
      teacherId: id,
      billingMonth: month,
    })
    .strict(),
  z
    .object({
      action: z.literal("report-transfer"),
      requestId,
      statementId: id,
      amountKzt: amount,
      paymentDate: z
        .string()
        .regex(/^20\d\d-\d\d-\d\d$/)
        .refine(
          (v) =>
            !isNaN(Date.parse(v)) &&
            new Date(v).toISOString().slice(0, 10) === v,
        ),
    })
    .strict(),
  z
    .object({
      action: z.literal("review-transfer"),
      requestId,
      transferId: id,
      decision: z.enum(["APPROVED", "REJECTED"]),
      bankReference: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z0-9-]{0,80}$/),
      reason: z.enum(["BANK_RECEIPT", "NOT_CONFIRMED"]),
    })
    .strict(),
  z
    .object({
      action: z.literal("statement-action"),
      requestId,
      statementId: id,
      kind: z.enum(["DISPUTE", "RESOLVE", "CANCEL"]),
      reason,
    })
    .strict(),
]);

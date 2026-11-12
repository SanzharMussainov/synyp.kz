import { z } from "zod";
const id = z.string().uuid(),
  version = z.number().int().nonnegative();
export const reasons = [
  "APPROVED_CONTENT",
  "CONTACTS",
  "INCOMPLETE",
  "MISLEADING",
  "POLICY_VIOLATION",
  "REQUEST_REVIEW",
  "RETENTION_PENDING",
  "INVALID_REQUEST",
  "RESTORED",
] as const;
const reason = z.enum(reasons);
export const kinds = [
  "Category",
  "Subject",
  "City",
  "EducationLevel",
  "ExamType",
] as const;
export const commandSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("level-suggestion"),
      id,
      decision: z.enum(["approve", "reject"]),
    })
    .strict(),
  z
    .object({
      action: z.literal("review"),
      kind: z.enum(["group", "profile"]),
      id,
      version,
      revisionId: id,
      decision: z.enum(["approve", "reject"]),
      reason,
      checked: z.literal(true),
    })
    .strict(),
  z
    .object({
      action: z.literal("user-status"),
      id,
      expectedUpdatedAt: z.string().datetime(),
      suspended: z.boolean(),
      reason,
    })
    .strict(),
  z
    .object({
      action: z.literal("deletion"),
      id,
      expectedUpdatedAt: z.string().datetime(),
      status: z.enum(["PROCESSING", "REJECTED", "PENDING"]),
      reason,
    })
    .strict(),
  z
    .object({
      action: z.literal("taxonomy-save"),
      kind: z.enum(kinds),
      id: z.union([id, z.literal("")]),
      name: z.string().trim().min(2).max(100),
      slug: z.string().regex(/^[a-z][a-z0-9-]{1,79}$/),
      description: z.string().trim().max(3000),
      categoryId: z.union([id, z.literal("")]),
      expectedName: z.string().max(100),
      expectedDescription: z.string().max(3000).default(""),
      expectedCategoryId: z.string().max(36).default(""),
    })
    .strict(),
  z
    .object({
      action: z.literal("taxonomy-delete"),
      kind: z.enum(kinds),
      id,
      expectedName: z.string().max(100),
      expectedDescription: z.string().max(3000).default(""),
      expectedCategoryId: z.string().max(36).default(""),
    })
    .strict(),
  z
    .object({ action: z.literal("seed-taxonomies"), confirm: z.literal(true) })
    .strict(),
]);

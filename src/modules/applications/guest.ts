import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { phoneSchema } from "@/modules/auth/phone";
import { POLICY_VERSION } from "@/modules/auth/policy";
import { clientLimit, limit } from "@/modules/auth/rate-limit";
import { contactFlags } from "@/modules/teaching/contacts";
import { checkApplicationTarget, createApplication } from "./service";

// Guest application (owner decision of 1 December 2026): a parent without an account
// leaves a name and a WhatsApp phone. The guest is a hidden PARENT user found by the
// normalized phone (migration 202612010001), so the relationship, the commission unit
// and the contact rules are the same as for a registered parent: the teacher sees the
// phone only after approving. A guest never signs in and gets no email.
//
// Nothing in the answer depends on what the phone already has (a pending application,
// a participation, a block, the pending limit): otherwise a teacher could try candidate
// numbers on its own group and learn whose phone it is before approving. For the same
// reason the typed name is kept on each application, never on the shared guest user.
// Accepted limitation: a teacher who tries a candidate number on its own group sees
// whether a new application appears (none appears when that phone already waits there).
// The group limit caps such tries; only verifying the phone by a code closes it.
// Guest applications are not linked to an account registered with the same phone (owner
// decision of 1 December 2026): the phone is not verified.

const id = z.string().uuid();
const nameMessage =
  "Имя: только буквы кириллицы или латиницы, пробел, дефис и апостроф — от 2 до 60 символов.";
// Cyrillic (Kazakh letters included) and Latin letters only: no digits, dots or links,
// so the name cannot carry a phone number or a contact past the approval. Spelled-out
// numbers cannot be blocked completely.
export const guestNameSchema = z
  .string()
  .transform((value) => value.normalize("NFKC").trim().replace(/\s+/g, " "))
  .pipe(
    z
      .string()
      .min(2, nameMessage)
      .max(60, nameMessage)
      .regex(
        /^[\p{Script=Cyrillic}\p{Script=Latin}][\p{Script=Cyrillic}\p{Script=Latin} '’-]*$/u,
        nameMessage,
      )
      .refine(
        (value) =>
          !contactFlags(value).length &&
          // \b is ASCII-only in JS even with the u flag: letter lookarounds instead.
          !/insta|инста|(?<!\p{L})(?:инст|тг|tg|vk|вк)(?!\p{L})/iu.test(value),
        "Укажите только имя — без контактов и названий мессенджеров.",
      ),
  );
export const guestApplicationSchema = z
  .object({
    groupId: id,
    revisionId: id,
    requestId: id,
    educationLevelId: z.union([id, z.literal("")]),
    name: guestNameSchema,
    phone: phoneSchema.refine((value) => value !== "", "Укажите телефон."),
    consent: z.literal(true),
    // Honeypot: hidden from people, filled in by simple bots.
    website: z.string().max(200),
  })
  .strict();

/** Most pending guest applications of one phone from the last GUEST_PENDING_DAYS. */
export const GUEST_PENDING_LIMIT = 3;
export const GUEST_PENDING_DAYS = 14;
/** Most guest applications to one group per day. */
export const GUEST_GROUP_DAILY_LIMIT = 30;
/** Shown wherever the guest user's own name would appear (finance, admin). */
export const GUEST_USER_NAME = "Родитель без регистрации"; // i18n-ignore: stored in the database
const GUEST_DOMAIN = "guest.synyp.invalid";

export async function guestApply(
  input: unknown,
  headers: Headers = new Headers(),
): Promise<{ accepted: true }> {
  const c = guestApplicationSchema.parse(input);
  // A bot that filled the hidden field gets the same answer and nothing is stored.
  if (c.website !== "") return { accepted: true };
  // The phone bucket goes before the group, so one phone cannot use up the daily
  // budget of a group. Every request counts, stored or silently dropped: counting only
  // stored applications would answer differently for a known phone once the group is
  // full. With the client address from the proxy each address has its own budget, so
  // one client cannot close the form for everybody (auth/rate-limit.ts).
  await clientLimit(headers, "guest-apply-global", {
    perClient: 20,
    ceiling: 600,
    shared: 120,
  });
  await limit("guest-apply", c.phone, 5, 86400);
  await limit("guest-apply-group", c.groupId, GUEST_GROUP_DAILY_LIMIT, 86400);
  return db.$transaction(async (tx) => {
    // The row lock of the upsert serialises concurrent requests from one phone.
    const rows = await tx.$queryRaw<{ id: string; suspended: boolean }[]>`
      INSERT INTO "User" ("id","name","email","role","phone","guest","updatedAt")
      VALUES (${randomUUID()}, ${GUEST_USER_NAME}, ${`guest-${randomUUID()}@${GUEST_DOMAIN}`},
              'PARENT', ${c.phone}, true, now())
      ON CONFLICT ("phone") WHERE "guest" DO UPDATE SET "updatedAt" = now()
      RETURNING "id","suspended"`;
    const guest = rows[0]!;
    const repeat = await tx.application.count({
      where: { requestId: c.requestId },
    });
    if (!repeat) {
      // The group, revision, seats and level go first: their errors do not depend on
      // the phone. Checked after the silent drop below, a wrong revisionId answered 409
      // for a new phone and 200 for a phone that already waits or takes part.
      await checkApplicationTarget(tx, c);
      const [pending, busy, active] = await Promise.all([
        tx.application.count({
          where: {
            status: "PENDING",
            createdAt: {
              gte: new Date(Date.now() - GUEST_PENDING_DAYS * 86400000),
            },
            relationship: { parentId: guest.id },
          },
        }),
        tx.application.count({
          where: {
            status: "PENDING",
            relationship: { parentId: guest.id, groupId: c.groupId },
          },
        }),
        tx.enrollment.count({
          where: {
            status: { in: ["ACTIVE", "CANCELLATION_REQUESTED"] },
            relationship: { parentId: guest.id, groupId: c.groupId },
          },
        }),
      ]);
      // Same answer as a stored application; nothing changes.
      if (guest.suspended || busy || active || pending >= GUEST_PENDING_LIMIT)
        return { accepted: true };
    }
    await createApplication(tx, guest.id, c, c.name);
    if (!repeat)
      await tx.consentRecord.createMany({
        data: [
          "PERSONAL_DATA_PROCESSING",
          "TERMS_ACCEPTANCE",
          "GUEST_CONTACT_SHARING",
        ].map((purpose) => ({
          userId: guest.id,
          purpose,
          policyVersion: POLICY_VERSION,
        })),
      });
    return { accepted: true };
  });
}

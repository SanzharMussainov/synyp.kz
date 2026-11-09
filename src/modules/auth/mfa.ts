import { db } from "@/lib/db";
import { auth } from "./engine";
import { DomainError } from "./errors";
import { limit } from "./rate-limit";
import { z } from "zod";
// The second factor lives in the database (migration 202611090002_admin_privilege_hardening).
// The application never reads the secret: it passes the code to synyp_admin.verify_mfa(),
// which alone may set Session."mfaVerifiedAt". Enrolment and reset are operator actions
// (scripts/admin-operator.ts); "start" only reports whether a factor is enrolled.
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }).strict(),
  z
    .object({
      action: z.literal("verify"),
      code: z.string().regex(/^(?:[0-9]{6}|[a-f0-9]{24})$/),
    })
    .strict(),
]);
export async function verifiedAdminSession(headers: Headers) {
  const session = await auth().api.getSession({ headers });
  if (!session) return false;
  return !!(await db.session.count({
    where: {
      id: session.session.id,
      userId: session.user.id,
      expiresAt: { gt: new Date() },
      mfaVerifiedAt: { not: null },
    },
  }));
}
export async function mfaCommand(headers: Headers, input: unknown) {
  const session = await auth().api.getSession({ headers });
  if (!session) throw new DomainError(401, "Войдите в аккаунт.");
  const id = session.user.id,
    sid = session.session.id;
  const allowed = await db.user.count({
    where: { id, role: "ADMIN", emailVerified: true, suspended: false },
  });
  if (!allowed) throw new DomainError(403, "Доступ запрещён.");
  await limit("admin-mfa", id, 10, 900);
  const c = command.parse(input);
  if (c.action === "start") {
    const [row] = await db.$queryRaw<{ enabled: boolean }[]>`
      SELECT synyp_admin.mfa_status(${id}) AS "enabled"`;
    return { configured: Boolean(row?.enabled) };
  }
  // Own statement, not an application transaction: failed attempts and the lockout
  // recorded by the database must persist even when this request is refused.
  const [row] = await db.$queryRaw<{ result: string }[]>`
    SELECT synyp_admin.verify_mfa(${sid}, ${c.code}) AS "result"`;
  if (row?.result === "VERIFIED" || row?.result === "RECOVERY")
    return { verified: true };
  if (row?.result === "LOCKED")
    throw new DomainError(
      429,
      "Слишком много неверных кодов. Повторите через 15 минут.",
    );
  if (row?.result === "NOT_ENROLLED")
    throw new DomainError(
      403,
      "Второй фактор не настроен. Его настраивает оператор.",
    );
  throw new DomainError(403, "Неверный или уже использованный код.");
}

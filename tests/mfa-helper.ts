import { auth } from "@/modules/auth/engine";
import { mfaCommand } from "@/modules/auth/mfa";
import { newFactor } from "@/modules/auth/mfa-operator";
import { totp } from "@/modules/auth/totp";
import { db as fixture } from "./fixture-db";
// Enrolment is an operator action since migration 202611090002: the fixture (owner-level)
// connection plays the operator with a synthetic secret, then the administrator confirms
// a code through the normal application path.
export async function operatorEnroll(userId: string) {
  const f = newFactor(userId);
  await fixture.$executeRaw`SELECT synyp_admin.enroll_mfa(${userId}, ${f.secretBytes}, ${f.recoveryHashes}::text[])`;
  return { secret: f.secret, codes: f.recoveryCodes };
}
export async function enrollTestAdmin(h: Headers) {
  const session = await auth().api.getSession({ headers: h });
  if (!session) throw Object.assign(Error("No session"), { status: 401 });
  const { secret, codes } = await operatorEnroll(session.user.id);
  const code = totp(secret, Math.floor(Date.now() / 30000));
  await mfaCommand(h, { action: "verify", code });
  return { code, secret, codes };
}

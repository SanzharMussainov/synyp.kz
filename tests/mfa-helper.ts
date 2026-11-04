import { mfaCommand } from "@/modules/auth/mfa";
import { totp } from "@/modules/auth/totp";
export async function enrollTestAdmin(h: Headers) {
  const setup = await mfaCommand(h, { action: "start" });
  if (!setup.secret) throw Error("Fresh synthetic admin expected");
  const code = totp(setup.secret, Math.floor(Date.now() / 30000));
  const result = await mfaCommand(h, { action: "verify", code });
  return { code, secret: setup.secret, codes: result.recoveryCodes! };
}

// Operator-side MFA material (scripts/admin-operator.ts, tests). The database stores the
// raw secret in synyp_admin.mfa_factor and SHA-256 hashes of the recovery codes; the
// public application never sees either (migration 202611090002).
import { createHash, randomBytes } from "node:crypto";
import { decodeSecret, newSecret } from "./totp";

/** Same formula as synyp_admin.verify_mfa(): sha256(userId ":" code), hex. */
export function recoveryCodeHash(userId: string, code: string) {
  return createHash("sha256")
    .update(userId + ":" + code, "utf8")
    .digest("hex");
}

export function newFactor(userId: string) {
  const secret = newSecret();
  const recoveryCodes = Array.from({ length: 10 }, () =>
    randomBytes(12).toString("hex"),
  );
  return {
    secret,
    secretBytes: decodeSecret(secret),
    recoveryCodes,
    recoveryHashes: recoveryCodes.map((c) => recoveryCodeHash(userId, c)),
  };
}

export function otpauthUri(email: string, secret: string) {
  return `otpauth://totp/${encodeURIComponent("Synyp:" + email)}?secret=${secret}&issuer=Synyp&algorithm=SHA1&digits=6&period=30`;
}

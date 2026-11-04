import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { db } from "@/lib/db";
import { auth } from "./engine";
import { DomainError } from "./errors";
import { limit } from "./rate-limit";
import { newSecret, totp } from "./totp";
import { z } from "zod";
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }).strict(),
  z
    .object({
      action: z.literal("verify"),
      code: z.string().regex(/^(?:[0-9]{6}|[a-f0-9]{24})$/),
    })
    .strict(),
]);
function key() {
  const s = process.env.MFA_ENCRYPTION_KEY;
  if (!s || !/^[a-f0-9]{64}$/i.test(s)) throw Error("MFA key unavailable");
  return Buffer.from(s, "hex");
}
function encrypt(secret: string, id: string) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key(), iv);
  c.setAAD(Buffer.from(id));
  const body = Buffer.concat([c.update(secret), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString("hex")).join(".");
}
function decrypt(value: string, id: string) {
  const [iv, tag, body] = value.split(".").map((s) => Buffer.from(s, "hex"));
  const d = createDecipheriv("aes-256-gcm", key(), iv!);
  d.setAAD(Buffer.from(id));
  d.setAuthTag(tag!);
  return Buffer.concat([d.update(body!), d.final()]).toString();
}
const digest = (id: string, code: string) =>
  createHmac("sha256", key())
    .update("recovery:" + id + ":" + code)
    .digest("hex");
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
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id"=${id} FOR UPDATE`;
    if (
      !(await tx.session.count({
        where: {
          id: sid,
          userId: id,
          expiresAt: { gt: new Date() },
          user: { role: "ADMIN", emailVerified: true, suspended: false },
        },
      }))
    )
      throw new DomainError(403, "Сессия недоступна.");
    const existing = await tx.adminMfaCredential.findUnique({
      where: { userId: id },
    });
    if (c.action === "start") {
      if (existing?.enabledAt) return { configured: true };
      const secret = newSecret(),
        encryptedSecret = encrypt(secret, id);
      await tx.adminMfaCredential.upsert({
        where: { userId: id },
        create: {
          userId: id,
          encryptedSecret,
          pendingSessionId: sid,
          recoveryCodeHashes: [],
        },
        update: { encryptedSecret, pendingSessionId: sid },
      });
      return { configured: false, secret };
    }
    const denied = () =>
      new DomainError(403, "Неверный или уже использованный код.");
    if (!existing || (!existing.enabledAt && existing.pendingSessionId !== sid))
      throw denied();
    let lastStep = existing.lastStep,
      hashes = existing.recoveryCodeHashes;
    let recoveryCodes: string[] | undefined;
    if (c.code.length === 6) {
      const secret = decrypt(existing.encryptedSecret, id),
        now = Math.floor(Date.now() / 30000);
      const step = [now, now - 1, now + 1].find(
        (n) =>
          BigInt(n) > (lastStep ?? -1n) &&
          timingSafeEqual(Buffer.from(totp(secret, n)), Buffer.from(c.code)),
      );
      if (step === undefined) throw denied();
      lastStep = BigInt(step);
    } else {
      const hash = digest(id, c.code);
      if (!existing.enabledAt || !hashes.includes(hash)) throw denied();
      hashes = hashes.filter((h) => h !== hash);
    }
    if (!existing.enabledAt) {
      recoveryCodes = Array.from({ length: 10 }, () =>
        randomBytes(12).toString("hex"),
      );
      hashes = recoveryCodes.map((code) => digest(id, code));
    }
    await tx.adminMfaCredential.update({
      where: { userId: id },
      data: {
        lastStep,
        recoveryCodeHashes: hashes,
        enabledAt: existing.enabledAt ?? new Date(),
        pendingSessionId: null,
      },
    });
    await tx.session.update({
      where: { id: sid },
      data: { mfaVerifiedAt: new Date() },
    });
    await tx.auditEvent.create({
      data: {
        actorId: id,
        targetId: id,
        action: existing.enabledAt ? "ADMIN_MFA_VERIFIED" : "ADMIN_MFA_ENABLED",
      },
    });
    return { verified: true, recoveryCodes };
  });
}

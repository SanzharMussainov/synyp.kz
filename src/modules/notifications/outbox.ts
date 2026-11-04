import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import nodemailer from "nodemailer";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { settings } from "@/modules/auth/settings";
import { appConfig } from "@/lib/config";

type Message = { to: string; subject: string; text: string };
function key() {
  const value = process.env.MAIL_ENCRYPTION_KEY;
  if (!value || !/^[a-f0-9]{64}$/i.test(value))
    throw new Error("Не настроен ключ шифрования локальной очереди.");
  return Buffer.from(value, "hex");
}
function encrypt(message: Message) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const payload = Buffer.concat([
    cipher.update(JSON.stringify(message), "utf8"),
    cipher.final(),
  ]);
  return [iv, cipher.getAuthTag(), payload]
    .map((part) => part.toString("base64"))
    .join(".");
}
function decrypt(payload: string): Message {
  const [iv, tag, data] = payload
    .split(".")
    .map((part) => Buffer.from(part, "base64"));
  if (!iv || !tag || !data) throw new Error("Повреждённая очередь.");
  const cipher = createDecipheriv("aes-256-gcm", key(), iv);
  cipher.setAuthTag(tag);
  return JSON.parse(
    Buffer.concat([cipher.update(data), cipher.final()]).toString("utf8"),
  );
}
export async function queueToken(
  tx: Prisma.TransactionClient,
  subjectId: string,
  email: string,
  token: string,
  purpose: "VERIFY_EMAIL" | "RESET_PASSWORD",
  expiresAt: Date,
) {
  const path = purpose === "VERIFY_EMAIL" ? "verify-email" : "reset-password";
  // Фрагмент не отправляется HTTP-серверу и не попадает в access logs.
  const url = `${settings().origin}/${path}#token=${token}`;
  const subject =
    purpose === "VERIFY_EMAIL" ? "Подтвердите email" : "Восстановление пароля";
  await tx.outboxMessage.create({
    data: {
      subjectId,
      encryptedPayload: encrypt({
        to: email,
        subject: `${appConfig.brandName}: ${subject}`,
        text: `${subject}:\n${url}\n\nЕсли вы не запрашивали это письмо, проигнорируйте его. Ссылка действует ограниченное время.`,
      }),
      expiresAt,
    },
  });
}
export async function sendPendingMail() {
  const host = process.env.SMTP_HOST || "127.0.0.1";
  if (
    !["127.0.0.1", "localhost", "mailpit"].includes(host) ||
    process.env.SMTP_MODE !== "local"
  )
    throw new Error(
      "Реальный SMTP не разрешён. Используйте локальный Mailpit.",
    );
  const transport = nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT || 1025),
    secure: false,
    ignoreTLS: true,
    logger: false,
    debug: false,
    connectionTimeout: 5000,
  });
  let sent = 0;
  for (let i = 0; i < 50; i++) {
    const rows = await db.$queryRaw<{ id: string; encryptedPayload: string }[]>`
      UPDATE "OutboxMessage" SET "lockedUntil" = NOW() + INTERVAL '60 seconds', "attempts" = "attempts" + 1
      WHERE "id" = (SELECT "id" FROM "OutboxMessage" WHERE "sentAt" IS NULL AND "expiresAt" > NOW() AND ("lockedUntil" IS NULL OR "lockedUntil" < NOW()) AND "attempts" < 5 ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT 1)
      RETURNING "id", "encryptedPayload"`;
    const row = rows[0];
    if (!row) break;
    try {
      const message = decrypt(row.encryptedPayload);
      await transport.sendMail({
        ...message,
        from: "synyp.kz <noreply@synyp.local>",
        messageId: `<${row.id}@synyp.local>`,
      });
      await db.outboxMessage.update({
        where: { id: row.id },
        data: { sentAt: new Date(), encryptedPayload: "", lockedUntil: null },
      });
      sent++;
    } catch {
      // Не выводим адреса, SMTP-ответы или токены в журналы.
      throw new Error(
        "Не удалось доставить локальную почту. Проверьте Mailpit; очередь сохранена.",
      );
    }
  }
  return sent;
}

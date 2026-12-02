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
export async function queueApplicationUpdate(
  tx: Prisma.TransactionClient,
  subjectId: string,
  action:
    | "apply"
    | "approve"
    | "reject"
    | "cancel-pending"
    | "request-cancellation"
    | "confirm-cancellation"
    | "complete",
) {
  const recipient = await tx.user.findFirst({
    where: { id: subjectId, suspended: false, emailVerified: true },
    select: { email: true },
  });
  if (!recipient) return;
  const subjects = {
    apply: "Новая заявка",
    approve: "Заявка одобрена",
    reject: "Заявка отклонена",
    "cancel-pending": "Заявка отменена",
    "request-cancellation": "Запрошена отмена участия",
    "confirm-cancellation": "Участие отменено",
    complete: "Участие завершено",
  };
  await tx.outboxMessage.create({
    data: {
      subjectId,
      expiresAt: new Date(Date.now() + 86400000),
      encryptedPayload: encrypt({
        to: recipient.email,
        subject: appConfig.brandName + " · " + subjects[action],
        text:
          subjects[action] +
          ". Подробности доступны после входа в личный кабинет: " +
          settings().origin +
          "/account",
      }),
    },
  });
}
/** One reminder email to a teacher: how many applications wait for an answer. */
export async function queueTeacherReminder(
  tx: Prisma.TransactionClient,
  teacherId: string,
  waiting: number,
) {
  if (waiting < 1) return;
  const recipient = await tx.user.findFirst({
    where: {
      id: teacherId,
      role: "TEACHER",
      emailVerified: true,
      suspended: false,
    },
    select: { email: true },
  });
  if (!recipient) return;
  await tx.outboxMessage.create({
    data: {
      subjectId: teacherId,
      expiresAt: new Date(Date.now() + 12 * 3600000),
      encryptedPayload: encrypt({
        to: recipient.email,
        subject: appConfig.brandName + " · Заявки ждут ответа",
        text:
          `Родители ждут вашего решения. Заявок без ответа: ${waiting}.\n\n` +
          "Ответьте в кабинете: " +
          settings().origin +
          "/teacher/applications?filter=new\n\n" +
          "Если мест нет или группа не подходит, отклоните заявку — родитель сможет выбрать другую группу.",
      }),
    },
  });
}
export async function queueReviewReminder(
  tx: Prisma.TransactionClient,
  parentId: string,
) {
  const recipient = await tx.user.findFirst({
    where: {
      id: parentId,
      role: "PARENT",
      emailVerified: true,
      suspended: false,
    },
    select: { email: true },
  });
  if (!recipient) throw new Error("Reminder recipient unavailable.");
  await tx.outboxMessage.create({
    data: {
      subjectId: parentId,
      expiresAt: new Date(Date.now() + 86400000),
      encryptedPayload: encrypt({
        to: recipient.email,
        subject: appConfig.brandName + " · Поделитесь впечатлениями о занятиях",
        text:
          "Если занятие состоялось, вы можете оставить отзыв о преподавателе в личном кабинете. " +
          settings().origin +
          "/parent/reviews",
      }),
    },
  });
}
export async function sendPendingMail() {
  const host = process.env.SMTP_HOST || "127.0.0.1";
  const local =
    process.env.SMTP_MODE === "local" &&
    ["127.0.0.1", "localhost", "mailpit"].includes(host);
  const external =
    process.env.SMTP_MODE === "approved-tls" &&
    process.env.SMTP_PROVIDER_APPROVED === "yes" &&
    process.env.DEPLOYMENT_ENV === "production";
  if (!local && !external)
    throw Error(
      "Реальный SMTP не разрешён. Требуется согласование провайдера.",
    );
  if (external) {
    settings();
    if (
      !process.env.SMTP_USER ||
      !process.env.SMTP_PASSWORD ||
      !process.env.SMTP_FROM ||
      !process.env.SMTP_HOST
    )
      throw Error("Проверьте настройки SMTP.");
  }
  const transport = nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT || (local ? 1025 : 465)),
    secure: external && Number(process.env.SMTP_PORT || 465) === 465,
    requireTLS: external,
    ignoreTLS: local,
    tls: { minVersion: "TLSv1.2", rejectUnauthorized: true },
    auth: external
      ? { user: process.env.SMTP_USER!, pass: process.env.SMTP_PASSWORD! }
      : undefined,
    logger: false,
    debug: false,
    connectionTimeout: 5000,
    socketTimeout: 30000,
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
        from: local ? "synyp.kz <noreply@synyp.local>" : process.env.SMTP_FROM!,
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

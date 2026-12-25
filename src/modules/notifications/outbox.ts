import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import nodemailer from "nodemailer";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { settings } from "@/modules/auth/settings";
import { appConfig } from "@/lib/config";
import { publicText } from "@/modules/catalog/public-text";
import { translate, withLocale, type Locale } from "@/i18n/locale";

// Язык писем (docs/I18N.md). Письмо со ссылкой (подтверждение email, сброс пароля)
// уходит на языке формы, с которой его запросили: язык известен в момент запроса.
// Язык пользователя в базе не хранится, поэтому уведомления о заявках и напоминания,
// которые приходят по действию другого человека или по расписанию, пока по-русски.

type Message = { to: string; subject: string; text: string };
function key() {
  const value = process.env.MAIL_ENCRYPTION_KEY;
  if (!value || !/^[a-f0-9]{64}$/i.test(value))
    // i18n-ignore: ошибка конфигурации для оператора.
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
  // i18n-ignore: ошибка для оператора.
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
  locale: Locale = "ru",
  // Проверенный адрес возврата (registrationReturnPath): после входа родитель
  // попадёт к группе, с которой начал, даже если откроет письмо на другом устройстве.
  next: string | null = null,
) {
  const path = purpose === "VERIFY_EMAIL" ? "/verify-email" : "/reset-password";
  // Фрагмент не отправляется HTTP-серверу и не попадает в access logs.
  const url = `${settings().origin}${withLocale(path, locale)}${next ? `?next=${encodeURIComponent(next)}` : ""}#token=${token}`;
  const subject =
    purpose === "VERIFY_EMAIL"
      ? translate(locale, "Подтвердите email")
      : translate(locale, "Восстановление пароля");
  const ignore = translate(
    locale,
    "Если вы не запрашивали это письмо, проигнорируйте его. Ссылка действует ограниченное время.",
  );
  await tx.outboxMessage.create({
    data: {
      subjectId,
      encryptedPayload: encrypt({
        to: email,
        subject: `${appConfig.brandName}: ${subject}`,
        text: `${subject}:\n${url}\n\n${ignore}`,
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
  application: { id: string; title: string },
) {
  const recipient = await tx.user.findFirst({
    where: { id: subjectId, suspended: false, emailVerified: true },
    select: { email: true, role: true },
  });
  if (!recipient) return;
  const cabinet = recipient.role === "TEACHER" ? "/teacher" : "/parent";
  // i18n-ignore-start: язык получателя не хранится — уведомление по-русски.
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
          `${subjects[action]}.\nГруппа: «${publicText(application.title)}».\n\n` +
          `Открыть заявку: ${settings().origin}${cabinet}/applications/${application.id}`,
      }),
    },
  });
  // i18n-ignore-end
}
/** One reminder email to a teacher: how many applications wait for an answer. */
/** Решение модератора: преподаватель узнаёт о нём из письма, а не заходя в кабинет. */
export async function queueReviewDecision(
  tx: Prisma.TransactionClient,
  teacherId: string,
  review: {
    approved: boolean;
    reason: string;
    /** null — профиль преподавателя. */
    group: { id: string; slug: string | null; title: string } | null;
    /** Видна ли в каталоге группа (для профиля — хотя бы одна группа) после решения. */
    visible: boolean;
  },
) {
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
  const { approved, group, visible } = review;
  const origin = settings().origin;
  // i18n-ignore-start: язык получателя не хранится — уведомление по-русски.
  const fixes: Record<string, string> = {
    CONTACTS: "уберите контакты и внешние ссылки",
    INCOMPLETE: "дополните описание",
    MISLEADING: "уточните недостоверные сведения",
    POLICY_VIOLATION: "приведите текст в соответствие с правилами платформы",
  };
  const fix = `Что исправить: ${fixes[review.reason] ?? "проверьте текст"}.\n`;
  let subject: string, text: string;
  if (group) {
    const title = `«${publicText(group.title)}»`;
    const cabinet = `${origin}/teacher/groups/${group.id}`;
    if (!approved) {
      subject = "Группе нужны исправления";
      text =
        `Модератор проверил группу ${title} и вернул её на исправление.\n${fix}` +
        (visible ? "В каталоге пока остаётся прежняя версия.\n" : "") +
        `\nИсправьте и отправьте снова: ${cabinet}`;
    } else if (visible) {
      subject = "Группа опубликована";
      text =
        `Группа ${title} прошла проверку, родители видят её в каталоге:\n` +
        `${origin}/groups/${group.slug}\n\n` +
        "Отправьте ссылку в родительские чаты. О новой заявке мы напишем.";
    } else {
      subject = "Группа прошла проверку";
      text =
        `Группа ${title} прошла проверку, но в каталоге её пока не видно: ` +
        "набор приостановлен или публичный профиль ещё не одобрен.\n\n" +
        `Открыть кабинет: ${origin}/teacher`;
    }
  } else if (approved) {
    subject = "Профиль одобрен";
    text =
      "Ваш публичный профиль прошёл проверку.\n" +
      (visible
        ? "Ваши одобренные группы видны в каталоге."
        : "Группа появится в каталоге, когда модератор одобрит и её.") +
      `\n\nОткрыть кабинет: ${origin}/teacher`;
  } else {
    subject = "Профилю нужны исправления";
    text =
      `Модератор проверил ваш публичный профиль и вернул его на исправление.\n${fix}` +
      `\nИсправьте и отправьте снова: ${origin}/teacher`;
  }
  // i18n-ignore-end
  await tx.outboxMessage.create({
    data: {
      subjectId: teacherId,
      expiresAt: new Date(Date.now() + 86400000),
      encryptedPayload: encrypt({
        to: recipient.email,
        subject: `${appConfig.brandName} · ${subject}`,
        text,
      }),
    },
  });
}
/** Письмо администратору: что ждёт проверки (src/modules/admin/review-notices.ts). */
export async function queueReviewNotice(
  tx: Prisma.TransactionClient,
  admin: { id: string; email: string },
  waiting: { groups: number; profiles: number },
  now: Date,
) {
  const origin = settings().origin;
  await tx.outboxMessage.create({
    data: {
      subjectId: admin.id,
      createdAt: now,
      expiresAt: new Date(now.getTime() + 86400000),
      encryptedPayload: encrypt({
        to: admin.email,
        // i18n-ignore-start: письмо администратору, язык получателя не хранится.
        subject: appConfig.brandName + " · Ждут проверки",
        text:
          "Преподаватели ждут проверки.\n\n" +
          (waiting.profiles
            ? `Профилей: ${waiting.profiles} — ${origin}/admin?section=profiles\n`
            : "") +
          (waiting.groups
            ? `Групп: ${waiting.groups} — ${origin}/admin?section=groups\n`
            : "") +
          "\nСначала одобрите профиль: без него группа не появится в каталоге.",
        // i18n-ignore-end
      }),
    },
  });
}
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
        // i18n-ignore-start: напоминание по расписанию, язык получателя не хранится.
        subject: appConfig.brandName + " · Заявки ждут ответа",
        text:
          `Родители ждут вашего решения. Заявок без ответа: ${waiting}.\n\n` +
          "Ответьте в кабинете: " +
          settings().origin +
          "/teacher/applications?filter=new\n\n" +
          "Если мест нет или группа не подходит, отклоните заявку — родитель сможет выбрать другую группу.",
        // i18n-ignore-end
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
        // i18n-ignore-start: напоминание по расписанию, язык получателя не хранится.
        subject: appConfig.brandName + " · Поделитесь впечатлениями о занятиях",
        text:
          "Если занятие состоялось, вы можете оставить отзыв о преподавателе в личном кабинете. " +
          settings().origin +
          "/parent/reviews",
        // i18n-ignore-end
      }),
    },
  });
}
/**
 * " (ESOCKET ECONNREFUSED CONN)": the code, the system error code (nodemailer keeps it as
 * originalCode), the SMTP stage and reply code of a failed delivery, so the operator (and a
 * failed test) sees why without a debugger. Only short tokens of letters, digits, spaces,
 * "_" and "-" pass: no address or server reply text gets into the message.
 */
export function deliveryFailure(error: unknown) {
  const { code, originalCode, command, responseCode } = (error ?? {}) as Record<
    string,
    unknown
  >;
  const parts = [code, originalCode, command, responseCode]
    .filter((part) => typeof part === "string" || typeof part === "number")
    .map(String)
    .filter((part) => /^[A-Za-z0-9 _-]{1,32}$/.test(part));
  return parts.length ? ` (${parts.join(" ")})` : "";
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
      // i18n-ignore: сообщение для оператора.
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
      // i18n-ignore: сообщение для оператора.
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
    } catch (error) {
      // Не выводим адреса, SMTP-ответы или токены в журналы: только код и этап ошибки.
      throw new Error(
        // i18n-ignore: сообщение для оператора.
        `Не удалось доставить локальную почту${deliveryFailure(error)}. Проверьте Mailpit; очередь сохранена.`,
      );
    }
  }
  return sent;
}

import { verifiedAdminSession } from "./mfa";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { Prisma, type Role } from "@/generated/prisma/client";
import { auth } from "./engine";
import { DomainError } from "./errors";
import { hashPassword } from "./password";
import { registerSchema, resetSchema, tokenSchema } from "./validation";
import { queueToken } from "@/modules/notifications/outbox";
import type { Locale } from "@/i18n/paths";
import { registrationReturnPath } from "@/lib/return-path";

import { POLICY_VERSION } from "./policy";
export { POLICY_VERSION };
// Одинаковые ответы для существующего и нового адреса: по ним нельзя узнать,
// зарегистрирован ли email.
export const genericMailMessage =
  "Проверьте почту: если адрес подходит, мы отправили письмо со ссылкой. Письма нет через 5 минут — загляните в «Спам».";
export const registerMailMessage =
  "Почти готово: откройте письмо и нажмите ссылку для подтверждения, затем войдите. Письма нет через 5 минут — загляните в «Спам». Если этот email уже зарегистрирован, просто войдите.";
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");

async function issueToken(
  tx: Prisma.TransactionClient,
  userId: string,
  email: string,
  purpose: "VERIFY_EMAIL" | "RESET_PASSWORD",
  locale: Locale,
  next: string | null,
) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(
    Date.now() + (purpose === "VERIFY_EMAIL" ? 86400 : 1800) * 1000,
  );
  await tx.actionToken.deleteMany({ where: { userId, purpose } });
  await tx.actionToken.create({
    data: { userId, purpose, tokenHash: digest(token), expiresAt },
  });
  await queueToken(tx, userId, email, token, purpose, expiresAt, locale, next);
}

// locale — язык формы: на нём уходит письмо со ссылкой (docs/I18N.md).
export async function register(input: unknown, locale: Locale = "ru") {
  const data = registerSchema.parse(input);
  const password = await hashPassword(data.password); // одинаковая дорогая операция для существующего адреса
  try {
    await db.$transaction(async (tx) => {
      const userId = randomUUID();
      await tx.user.create({
        data: {
          id: userId,
          email: data.email,
          role: data.role,
          // i18n-ignore: имя по умолчанию хранится в базе, это не сообщение.
          name: data.displayName || "Родитель",
          accounts: {
            create: { accountId: userId, providerId: "credential", password },
          },
          consents: {
            create: [
              {
                purpose: "PERSONAL_DATA_PROCESSING",
                policyVersion: POLICY_VERSION,
              },
              { purpose: "TERMS_ACCEPTANCE", policyVersion: POLICY_VERSION },
            ],
          },
          ...(data.role === "TEACHER"
            ? { teacherProfile: { create: { displayName: data.displayName! } } }
            : {}),
        },
      });
      await issueToken(
        tx,
        userId,
        data.email,
        "VERIFY_EMAIL",
        locale,
        // Заявку подаёт родитель: преподавателю возвращаться к ней незачем.
        data.role === "PARENT" ? registrationReturnPath(data.next) : null,
      );
    });
  } catch (error) {
    if (!(
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ))
      throw error;
  }
  return registerMailMessage;
}

export async function requestToken(
  email: string,
  purpose: "VERIFY_EMAIL" | "RESET_PASSWORD",
  locale: Locale = "ru",
  next?: string,
) {
  await db.$transaction(async (tx) => {
    const users = await tx.$queryRaw<
      {
        id: string;
        emailVerified: boolean;
        suspended: boolean;
        role: string;
      }[]
    >`SELECT "id", "emailVerified", "suspended", "role" FROM "User" WHERE "email" = ${email} FOR UPDATE`;
    const user = users[0];
    // Administrator passwords are reset by the operator: the database refuses to change
    // an ADMIN's credentials from the application role (migration 202611090002).
    if (
      !user ||
      user.suspended ||
      (purpose === "VERIFY_EMAIL" && user.emailVerified) ||
      (purpose === "RESET_PASSWORD" && user.role === "ADMIN")
    )
      return;
    await issueToken(
      tx,
      user.id,
      email,
      purpose,
      locale,
      purpose === "VERIFY_EMAIL" && user.role === "PARENT"
        ? registrationReturnPath(next)
        : null,
    );
  });
  return genericMailMessage;
}

export async function consumeToken(
  input: unknown,
  purpose: "VERIFY_EMAIL" | "RESET_PASSWORD",
) {
  const data =
    purpose === "RESET_PASSWORD"
      ? resetSchema.parse(input)
      : tokenSchema.parse(input);
  const password =
    "password" in data && typeof data.password === "string"
      ? await hashPassword(data.password)
      : null;
  await db.$transaction(async (tx) => {
    const token = await tx.actionToken.findUnique({
      where: { tokenHash: digest(data.token) },
    });
    if (!token || token.purpose !== purpose || token.expiresAt <= new Date())
      throw new DomainError(
        400,
        "Ссылка недействительна или истекла. Запросите новую.",
      );
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${token.userId} FOR UPDATE`;
    const consumed = await tx.actionToken.deleteMany({
      where: { id: token.id, expiresAt: { gt: new Date() } },
    });
    if (consumed.count !== 1)
      throw new DomainError(400, "Ссылка уже использована.");
    if (purpose === "VERIFY_EMAIL") {
      await tx.user.update({
        where: { id: token.userId },
        data: { emailVerified: true },
      });
    } else {
      await tx.account.updateMany({
        where: { userId: token.userId, providerId: "credential" },
        data: { password },
      });
      await tx.session.deleteMany({ where: { userId: token.userId } });
      await tx.actionToken.deleteMany({
        where: { userId: token.userId, purpose: "RESET_PASSWORD" },
      });
    }
    await tx.auditEvent.create({
      data: { actorId: token.userId, action: purpose, targetId: token.userId },
    });
  });
}

export async function currentUser(headers: Headers) {
  const session = await auth().api.getSession({ headers });
  if (!session) return null;
  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      emailVerified: true,
      phone: true,
      city: true,
      suspended: true,
      deletionRequest: { select: { status: true } },
    },
  });
  return user && user.emailVerified && !user.suspended ? user : null;
}
export async function requireUser(headers: Headers, roles?: Role[]) {
  const user = await currentUser(headers);
  if (!user) throw new DomainError(401, "Войдите в аккаунт.");
  if (roles && !roles.includes(user.role))
    throw new DomainError(403, "Недостаточно прав доступа.");
  if (user.role === "ADMIN" && !(await verifiedAdminSession(headers)))
    throw new DomainError(403, "Требуется подтверждение MFA.");
  return user;
}

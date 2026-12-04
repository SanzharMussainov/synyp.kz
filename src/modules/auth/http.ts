import { mfaCommand } from "./mfa";
import { ZodError } from "zod";
import { auth } from "./engine";
import { DomainError } from "./errors";
import { describeError, originError } from "./error-help";
import { clientLimit, limit, loginLimit } from "./rate-limit";
import { settings } from "./settings";
import { emailRequestSchema, loginSchema, registerSchema } from "./validation";
import {
  consumeToken,
  currentUser,
  register,
  requestToken,
  requireUser,
} from "./service";
import { requestDeletion, updateProfile } from "@/modules/users/service";
import { requestLocale, translate } from "@/i18n/locale";

const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
export async function handleAuth(request: Request, action: string) {
  // Язык сообщений — из заголовка формы (docs/I18N.md, п. 9); без него русский.
  const locale = requestLocale(request);
  const t = (text: string) => translate(locale, text);
  try {
    if (request.method === "GET") {
      if (action !== "session")
        return json({ message: t("Страница не найдена.") }, 404);
      const user = await currentUser(request.headers);
      return json({ user });
    }
    if (request.method !== "POST")
      return json({ message: t("Метод не поддерживается.") }, 405);
    const origin = request.headers.get("origin");
    if (origin !== settings().origin) throw originError(locale);
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      throw new DomainError(415, "Требуется JSON.");
    if (Number(request.headers.get("content-length") || 0) > 8192)
      throw new DomainError(413, "Запрос слишком большой.");
    // Не доверяем клиентскому X-Forwarded-For: адрес клиента берём только из заголовка
    // нашего прокси (client-ip.ts); без него — общий бюджет на весь сайт.
    await clientLimit(request.headers, "global-auth", {
      perClient: 300,
      ceiling: 3000,
      shared: 300,
    });
    const reader = request.body?.getReader();
    let raw = "";
    if (reader) {
      const decoder = new TextDecoder();
      let bytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > 8192) {
          await reader.cancel();
          throw new DomainError(413, "Запрос слишком большой.");
        }
        raw += decoder.decode(value, { stream: true });
      }
      raw += decoder.decode();
    }
    let body: unknown;
    try {
      body = JSON.parse(raw || "{}");
    } catch {
      throw new DomainError(400, "Некорректный запрос.");
    }
    if (action === "mfa") return json(await mfaCommand(request.headers, body));
    if (action === "register") {
      const data = registerSchema.parse(body);
      await limit("register", data.email, 3);
      return json({ message: t(await register(data, locale)) });
    }
    if (action === "login") {
      const data = loginSchema.parse(body);
      const attempt = await loginLimit(request.headers, data.email);
      const response = await auth().api.signInEmail({
        body: data,
        headers: request.headers,
        asResponse: true,
      });
      if (!response.ok)
        throw new DomainError(
          401,
          "Не удалось войти. Проверьте email, пароль и подтверждение почты.",
        );
      // Состояние аккаунта проверяем независимо от клиентских полей и данных cookie.
      const { db } = await import("@/lib/db");
      const user = await db.user.findUnique({ where: { email: data.email } });
      if (!user || user.suspended) {
        if (user) await db.session.deleteMany({ where: { userId: user.id } });
        throw new DomainError(
          401,
          "Не удалось войти. Проверьте email, пароль и подтверждение почты.",
        );
      }
      // Куда перейти после входа, если страница входа не получила адрес возврата.
      const cabinet = {
        PARENT: "/parent",
        TEACHER: "/teacher",
        ADMIN: "/admin",
      }[user.role];
      await attempt.succeeded();
      const result = json({ message: t("Вход выполнен."), cabinet });
      for (const cookie of response.headers.getSetCookie())
        result.headers.append("set-cookie", cookie);
      return result;
    }
    if (action === "logout") {
      const response = await auth().api.signOut({
        headers: request.headers,
        asResponse: true,
      });
      const result = json({ message: t("Вы вышли из аккаунта.") });
      for (const cookie of response.headers.getSetCookie())
        result.headers.append("set-cookie", cookie);
      return result;
    }
    if (action === "resend-verification" || action === "forgot-password") {
      const { email } = emailRequestSchema.parse(body);
      await limit("mail", email, 3);
      return json({
        message: t(
          await requestToken(
            email,
            action === "forgot-password" ? "RESET_PASSWORD" : "VERIFY_EMAIL",
            locale,
          ),
        ),
      });
    }
    if (action === "verify-email" || action === "reset-password") {
      await clientLimit(request.headers, "token-check", {
        perClient: 60,
        ceiling: 600,
        shared: 60,
      });
      await consumeToken(
        body,
        action === "verify-email" ? "VERIFY_EMAIL" : "RESET_PASSWORD",
      );
      return json({
        message: t(
          action === "verify-email"
            ? "Email подтверждён. Теперь можно войти."
            : "Пароль изменён. Войдите заново.",
        ),
      });
    }
    if (action === "profile") {
      const user = await requireUser(request.headers);
      await limit("profile", user.id, 20);
      await updateProfile(request.headers, body);
      return json({ message: t("Профиль сохранён.") });
    }
    if (action === "delete-request") {
      const user = await requireUser(request.headers);
      await limit("delete-request", user.id, 3);
      if ((body as { confirm?: unknown })?.confirm !== true)
        throw new DomainError(400, "Подтвердите запрос удаления.");
      await requestDeletion(request.headers);
      return json({
        message: t(
          "Запрос зарегистрирован. Данные не удаляются автоматически; применяются правила хранения и правовая проверка.",
        ),
      });
    }
    return json({ message: t("Страница не найдена.") }, 404);
  } catch (error) {
    if (
      error instanceof ZodError &&
      error.issues.some((issue) => issue.path[0] === "phone")
    )
      return json(
        {
          message: t(
            "Укажите полный телефон: +7 или 8 и ещё 10 цифр (например, +7 7XX XXX XX XX) либо международный номер с +.",
          ),
        },
        400,
      );
    if (error instanceof ZodError)
      return json(
        {
          message: t(
            "Проверьте поля: корректный email, пароль от 12 до 128 символов, роль и явное согласие. Для преподавателя укажите имя от 2 до 80 символов.",
          ),
        },
        400,
      );
    if (error instanceof DomainError) {
      const response = json(
        { message: describeError(error.status, error.message, locale) },
        error.status,
      );
      if (error.status === 429) response.headers.set("Retry-After", "900");
      return response;
    }
    // Не печатаем исключения ORM/Auth/SMTP: они могут содержать приватные входные данные.
    return json(
      {
        message: describeError(
          500,
          "Операция временно недоступна. Повторите позже.",
          locale,
        ),
      },
      503,
    );
  }
}

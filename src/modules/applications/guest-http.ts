import { ZodError } from "zod";
import { DomainError } from "@/modules/auth/errors";
import { describeError, originError } from "@/modules/auth/error-help";
import { settings } from "@/modules/auth/settings";
import { requestLocale, translate } from "@/i18n/locale";
import { guestApply } from "./guest";

const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
    },
  });

/** POST /api/guest-applications: an application without an account. */
export async function handleGuestApplication(request: Request) {
  // Язык сообщений — из заголовка формы (docs/I18N.md, п. 9); без него русский.
  const locale = requestLocale(request);
  const t = (text: string) => translate(locale, text);
  try {
    if (request.method !== "POST")
      return json({ message: t("Метод не поддерживается.") }, 405);
    if (request.headers.get("origin") !== settings().origin)
      throw originError(locale);
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      throw new DomainError(415, "Требуется JSON.");
    const reader = request.body?.getReader();
    let raw = "",
      bytes = 0;
    const decoder = new TextDecoder();
    if (reader)
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > 4096) {
          await reader.cancel();
          throw new DomainError(413, "Запрос слишком большой.");
        }
        raw += decoder.decode(value, { stream: true });
      }
    raw += decoder.decode();
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      throw new DomainError(400, "Некорректный запрос.");
    }
    await guestApply(input, request.headers);
    // The application id is not returned: a guest has no page to open it.
    return json({
      message: t(
        "Заявка отправлена. Если преподаватель её одобрит, он напишет вам в WhatsApp.",
      ),
    });
  } catch (error) {
    if (error instanceof DomainError)
      return json(
        { message: describeError(error.status, error.message, locale) },
        error.status,
      );
    if (error instanceof ZodError) {
      const field = error.issues[0];
      const known =
        field && ["name", "phone", "consent"].includes(String(field.path[0]));
      // Текст поля имени или телефона — ключ словаря из схемы (guest.ts, phone.ts).
      return json(
        {
          message: t(
            known && field.path[0] !== "consent"
              ? field.message
              : known
                ? "Отметьте согласие на передачу имени и телефона преподавателю."
                : "Проверьте данные формы и отправьте её ещё раз.",
          ),
        },
        400,
      );
    }
    return json(
      {
        message: describeError(
          500,
          "Не удалось отправить заявку. Обновите страницу и повторите позже.",
          locale,
        ),
      },
      500,
    );
  }
}

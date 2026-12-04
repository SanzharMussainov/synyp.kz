import { ZodError } from "zod";
import { DomainError } from "@/modules/auth/errors";
import { describeError, originError } from "@/modules/auth/error-help";
import { settings } from "@/modules/auth/settings";
import { requireUser } from "@/modules/auth/service";
import { limit } from "@/modules/auth/rate-limit";
import { teachingCommand } from "./service";
import { groupFieldErrors } from "./validation";
import { requestLocale, translate } from "@/i18n/locale";
const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
export async function handleTeaching(request: Request) {
  // Язык сообщений — из заголовка формы (docs/I18N.md, п. 9); без него русский.
  const locale = requestLocale(request);
  const t = (text: string, vars?: Record<string, string | number>) =>
    translate(locale, text, vars);
  try {
    if (request.method !== "POST")
      return json({ message: t("Метод не поддерживается.") }, 405);
    if (request.headers.get("origin") !== settings().origin)
      throw originError(locale);
    const user = await requireUser(request.headers, ["TEACHER"]);
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      throw new DomainError(415, "Требуется JSON.");
    await limit("teaching-write", user.id, 80, 900);
    const reader = request.body?.getReader();
    let raw = "";
    let bytes = 0;
    const decoder = new TextDecoder();
    if (reader)
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > 49152) {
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
      throw new DomainError(400, "Некорректный JSON.");
    }
    return json({
      ...(await teachingCommand(request.headers, input)),
      message: t("Изменения сохранены."),
    });
  } catch (error) {
    if (error instanceof DomainError)
      return json(
        { message: describeError(error.status, error.message, locale) },
        error.status,
      );
    if (error instanceof ZodError)
      return json(
        {
          message: groupFieldErrors(error.issues, t),
        },
        400,
      );
    // Не логируем payload, содержимое редакций или ошибки SQL с приватными данными.
    return json(
      {
        message: describeError(
          500,
          "Не удалось сохранить изменения. Попробуйте позже.",
          locale,
        ),
      },
      500,
    );
  }
}

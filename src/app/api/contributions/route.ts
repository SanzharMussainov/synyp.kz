import { limit } from "@/modules/auth/rate-limit";
import { requireUser } from "@/modules/auth/service";
import { settings } from "@/modules/auth/settings";
import { contribute } from "@/modules/reviews/service";
import { DomainError } from "@/modules/auth/errors";
import { describeError, originError } from "@/modules/auth/error-help";
import { requestLocale, translate } from "@/i18n/locale";
let activeRequests = 0;
// One upload at a time per account: four slow uploads of one account used to take all
// four slots and turn everybody else away (security audit of 4 December 2026).
const activeUsers = new Set<string>();
const responseHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex",
};
export async function POST(request: Request) {
  // Язык сообщений — из заголовка формы (docs/I18N.md, п. 9); без него русский.
  const locale = requestLocale(request);
  const t = (text: string) => translate(locale, text);
  if (activeRequests >= 4)
    return Response.json(
      { message: t("Повторите запрос позже.") },
      { status: 429, headers: responseHeaders },
    );
  activeRequests++;
  let owner: string | undefined;
  try {
    if (request.headers.get("origin") !== settings().origin)
      throw originError(locale);
    const user = await requireUser(request.headers);
    if (activeUsers.has(user.id))
      throw new DomainError(429, "Слишком много запросов. Повторите позже.");
    activeUsers.add(user.id);
    owner = user.id;
    await limit("contribution-http", user.id, 100, 900);
    const reader = request.body?.getReader();
    if (!reader) throw new DomainError(400, "Пустой запрос.");
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      void reader.cancel().catch(() => {});
    }, 20000);
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > (user.role === "TEACHER" ? 5300000 : 16384)) {
          await reader.cancel();
          throw new DomainError(413, "Превышен размер запроса.");
        }
        parts.push(new Uint8Array(value));
      }
      if (timedOut) throw new DomainError(408, "Время загрузки истекло.");
    } finally {
      clearTimeout(timeout);
      reader.releaseLock();
    }
    const form = await new Response(new Blob(parts), {
      headers: { "content-type": request.headers.get("content-type") || "" },
    }).formData();
    await contribute(request.headers, form);
    return Response.json(
      { message: t("Сохранено.") },
      { headers: responseHeaders },
    );
  } catch (error) {
    return Response.json(
      {
        message:
          error instanceof DomainError
            ? describeError(error.status, error.message, locale)
            : t("Проверьте введённые данные или формат фотографии."),
      },
      {
        status: error instanceof DomainError ? error.status : 400,
        headers: responseHeaders,
      },
    );
  } finally {
    activeRequests--;
    if (owner) activeUsers.delete(owner);
  }
}

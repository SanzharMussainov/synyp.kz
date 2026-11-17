import { ZodError } from "zod";
import { DomainError } from "@/modules/auth/errors";
import { describeError, originError } from "@/modules/auth/error-help";
import { requireUser } from "@/modules/auth/service";
import { settings } from "@/modules/auth/settings";
import { limit } from "@/modules/auth/rate-limit";
import { financeCommand, financeData } from "./service";
const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
    },
  });
export async function handleFinance(request: Request) {
  try {
    if (request.method !== "POST")
      return json({ message: "Метод не поддерживается." }, 405);
    if (request.headers.get("origin") !== settings().origin)
      throw originError();
    const user = await requireUser(request.headers, ["TEACHER", "ADMIN"]);
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      throw new DomainError(415, "Требуется JSON.");
    await limit("finance-write", user.id, 100, 900);
    const reader = request.body?.getReader();
    let raw = "",
      bytes = 0;
    const decoder = new TextDecoder();
    if (reader)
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
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      throw new DomainError(400, "Некорректный JSON.");
    }
    return json({
      ...(await financeCommand(request.headers, input)),
      message: "Финансовая операция записана.",
    });
  } catch (error) {
    if (error instanceof DomainError)
      return json(
        { message: describeError(error.status, error.message) },
        error.status,
      );
    if (error instanceof ZodError)
      return json(
        {
          message: "Проверьте сумму, месяц, идентификатор и причину операции.",
        },
        400,
      );
    return json(
      {
        message: describeError(
          500,
          "Операция не выполнена. Обновите страницу и повторите с тем же ключом запроса.",
        ),
      },
      500,
    );
  }
}
export async function exportStatement(request: Request) {
  try {
    const user = await requireUser(request.headers, ["TEACHER", "ADMIN"]);
    const url = new URL(request.url);
    const id = url.searchParams.get("id") || "";
    const { db } = await import("@/lib/db");
    const row = await db.financeStatement.findFirst({
      where: { id, ...(user.role === "TEACHER" ? { teacherId: user.id } : {}) },
    });
    if (!row) throw new DomainError(404, "Ведомость не найдена.");
    const data = await financeData(request.headers, row.teacherId);
    if (data.kind !== "finance")
      throw new DomainError(404, "Ведомость не найдена.");
    const s = data.statements.find((s) => s.id === id)!;
    const records = [
      ["Внутренняя ведомость, не фискальный документ"],
      ["Ведомость", s.id],
      ["Месяц выставления", s.billingMonth],
      ["Сумма, тиыны", s.amountTiyn.toString()],
      ["Зачтено, тиыны", s.paidTiyn.toString()],
      ["К оплате, тиыны", s.dueTiyn.toString()],
      ["Отменена", s.cancelled ? "да" : "нет"],
      [
        "Связь",
        "Месяц услуги",
        "Нетто, тиыны",
        "Тариф",
        "Ставка bps",
        "Ранее выставлено, тиыны",
        "Текущая комиссия, тиыны",
        "Строка, тиыны",
      ],
      ...s.lines.map((l) => [
        l.relationshipId,
        l.serviceMonth,
        l.netTiyn.toString(),
        l.tariff,
        l.tariff === "ONE_WEEK_LESSON_VALUE" ? "" : String(l.rateBps),
        l.previousTiyn.toString(),
        l.targetTiyn.toString(),
        l.amountTiyn.toString(),
      ]),
    ];
    const csv =
      "\uFEFF" +
      records
        .map((r) => r.map((v) => '"' + v.replaceAll('"', '""') + '"').join(";"))
        .join("\r\n");
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="synyp-${s.id}.csv"`,
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  } catch (error) {
    return json(
      { message: "Выгрузка недоступна." },
      error instanceof DomainError ? error.status : 500,
    );
  }
}

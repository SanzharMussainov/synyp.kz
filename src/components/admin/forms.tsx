"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import { LANG_HINT, msg } from "@/i18n/core";
// Подписи кнопок (label) приходят готовыми со страницы: их переводит сервер.
const reasons = {
  APPROVED_CONTENT: msg("Содержание проверено"),
  CONTACTS: msg("Контакты или ссылки"),
  INCOMPLETE: msg("Недостаточно сведений"),
  MISLEADING: msg("Недостоверные сведения"),
  POLICY_VIOLATION: msg("Нарушение правил"),
  REQUEST_REVIEW: msg("Запрос принят на рассмотрение"),
  RETENTION_PENDING: msg("Ожидается согласование хранения"),
  INVALID_REQUEST: msg("Запрос не подтверждён"),
  RESTORED: msg("Основание ограничения устранено"),
};
const field = "mt-2 block w-full rounded-xl border bg-card p-3";
export function AdminAction({
  body,
  label,
  review = false,
  reasonRequired = true,
}: {
  body: Record<string, unknown>;
  label: string;
  review?: boolean;
  reasonRequired?: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const router = useRouter();
  const { t, locale } = useI18n();
  const allowed =
    body.action === "review"
      ? body.decision === "approve"
        ? ["APPROVED_CONTENT"]
        : ["CONTACTS", "INCOMPLETE", "MISLEADING", "POLICY_VIOLATION"]
      : body.action === "user-status"
        ? body.suspended
          ? ["POLICY_VIOLATION", "MISLEADING"]
          : ["RESTORED"]
        : body.status === "REJECTED"
          ? ["INVALID_REQUEST"]
          : ["REQUEST_REVIEW", "RETENTION_PENDING"];
  // Отказ и ограничение не выглядят так же, как одобрение рядом.
  const negative =
    body.decision === "reject" ||
    body.suspended === true ||
    body.status === "REJECTED";
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      const r = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json", [LANG_HINT]: locale },
        body: JSON.stringify({
          ...body,
          ...(reasonRequired ? { reason: f.get("reason") } : {}),
          ...(review ? { checked: f.get("checked") === "on" } : {}),
        }),
      });
      setMessage((await r.json()).message);
      if (r.ok) router.refresh();
    } catch {
      setMessage(t("Нет связи с сервером."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="my-3 rounded-xl border p-4 space-y-3">
      {reasonRequired && (
        <label className="block text-sm">
          {t("Причина")}
          <select name="reason" required className={field} defaultValue="">
            <option value="" disabled>
              {t("Выберите причину")}
            </option>
            {Object.entries(reasons)
              .filter(([v]) => allowed.includes(v))
              .map(([v, n]) => (
                <option key={v} value={v}>
                  {t(n)}
                </option>
              ))}
          </select>
        </label>
      )}
      <label className="flex gap-2 text-sm">
        <input type="checkbox" name="checked" required />
        {review
          ? t(
              "Я проверил весь текст, расписание, условия и отсутствие контактов перед публикацией.",
            )
          : t("Подтверждаю действие.")}
      </label>
      <Button disabled={busy} variant={negative ? "outline" : "default"}>
        {label}
      </Button>
      <p role="status">{message}</p>
    </form>
  );
}
type Item = {
  id: string;
  name: string;
  slug: string;
  description?: string;
  categoryId?: string;
};
export function TaxonomyForm({
  kind,
  item,
  categories,
}: {
  kind: string;
  item?: Item;
  categories: Item[];
}) {
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const router = useRouter();
  const { t, locale } = useI18n();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      const r = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json", [LANG_HINT]: locale },
        body: JSON.stringify({
          action: "taxonomy-save",
          kind,
          id: item?.id || "",
          expectedName: item?.name || "",
          expectedDescription: item?.description || "",
          expectedCategoryId: item?.categoryId || "",
          name: f.get("name"),
          slug: item?.slug || f.get("slug"),
          description: f.get("description") || "",
          categoryId: f.get("categoryId") || "",
        }),
      });
      setMessage((await r.json()).message);
      if (r.ok) router.refresh();
    } catch {
      setMessage(t("Ошибка соединения."));
    } finally {
      setBusy(false);
    }
  }
  // Значения справочников вводятся и показываются по-русски, как хранятся в базе:
  // казахский перевод названий — в словаре src/i18n/kk/taxonomy.ts.
  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border p-4">
      <label className="block">
        {t("Название")}
        <input
          name="name"
          defaultValue={item?.name}
          required
          minLength={2}
          maxLength={100}
          className={field}
        />
      </label>
      <label className="block">
        {t("Slug (после создания не меняется)")}
        <input
          name="slug"
          defaultValue={item?.slug}
          readOnly={!!item}
          required
          pattern="[a-z][a-z0-9-]+"
          className={field}
        />
      </label>
      {["Subject", "City"].includes(kind) && (
        <label className="block">
          {t("Описание")}
          <textarea
            name="description"
            defaultValue={item?.description}
            minLength={40}
            maxLength={3000}
            required
            className={field}
          />
        </label>
      )}
      {kind === "Subject" && (
        <label className="block">
          {t("Категория")}
          <select
            name="categoryId"
            defaultValue={item?.categoryId}
            required
            className={field}
          >
            <option value="">{t("Выберите")}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Button disabled={busy}>{t("Сохранить справочник")}</Button>
      <p role="status">{message}</p>
    </form>
  );
}

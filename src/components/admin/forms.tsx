"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
const reasons = {
  APPROVED_CONTENT: "Содержание проверено",
  CONTACTS: "Контакты или ссылки",
  INCOMPLETE: "Недостаточно сведений",
  MISLEADING: "Недостоверные сведения",
  POLICY_VIOLATION: "Нарушение правил",
  REQUEST_REVIEW: "Запрос принят на рассмотрение",
  RETENTION_PENDING: "Ожидается согласование хранения",
  INVALID_REQUEST: "Запрос не подтверждён",
  RESTORED: "Основание ограничения устранено",
};
const field = "mt-2 block w-full rounded-xl border bg-white p-3";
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
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      const r = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...body,
          ...(reasonRequired ? { reason: f.get("reason") } : {}),
          ...(review ? { checked: f.get("checked") === "on" } : {}),
        }),
      });
      setMessage((await r.json()).message);
      if (r.ok) router.refresh();
    } catch {
      setMessage("Нет связи с сервером.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="my-3 rounded-xl border p-4 space-y-3">
      {reasonRequired && (
        <label className="block text-sm">
          Причина
          <select name="reason" required className={field} defaultValue="">
            <option value="" disabled>
              Выберите причину
            </option>
            {Object.entries(reasons)
              .filter(([v]) => allowed.includes(v))
              .map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ))}
          </select>
        </label>
      )}
      <label className="flex gap-2 text-sm">
        <input type="checkbox" name="checked" required />
        {review
          ? "Я проверил весь текст, расписание, условия и отсутствие контактов перед публикацией."
          : "Подтверждаю действие."}
      </label>
      <Button disabled={busy}>{label}</Button>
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
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      const r = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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
      setMessage("Ошибка соединения.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border p-4">
      <label className="block">
        Название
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
        Slug (после создания не меняется)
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
          Описание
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
          Категория
          <select
            name="categoryId"
            defaultValue={item?.categoryId}
            required
            className={field}
          >
            <option value="">Выберите</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Button disabled={busy}>Сохранить справочник</Button>
      <p role="status">{message}</p>
    </form>
  );
}

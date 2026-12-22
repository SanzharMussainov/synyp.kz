"use client";
import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import { LANG_HINT } from "@/i18n/core";
// Подписи полей и кнопки приходят от сервера уже переведёнными.
type Field = {
  name: string;
  label: string;
  type?: "month" | "date" | "text";
  options?: { value: string; label: string }[];
};
export function FinanceForm({
  body,
  label,
  fields = [],
  repeatable = false,
}: {
  body: Record<string, unknown>;
  label: string;
  fields?: Field[];
  repeatable?: boolean;
}) {
  const key = useRef<string | null>(null),
    form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false),
    [done, setDone] = useState(false),
    [message, setMessage] = useState("");
  const router = useRouter();
  const { t, locale } = useI18n();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || done) return;
    key.current ??= crypto.randomUUID();
    const f = new FormData(e.currentTarget);
    const input = {
      ...body,
      ...Object.fromEntries(
        fields.map((x) => [x.name, String(f.get(x.name) || "")]),
      ),
      requestId: key.current,
    };
    setBusy(true);
    setMessage("");
    try {
      const r = await fetch("/api/finance", {
        method: "POST",
        headers: { "Content-Type": "application/json", [LANG_HINT]: locale },
        body: JSON.stringify(input),
      });
      setMessage((await r.json()).message);
      if (r.ok) {
        setDone(true);
        router.refresh();
      }
    } catch {
      setMessage(
        t(
          "Нет связи. Повторите запрос без изменения полей: ключ операции сохранён.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      ref={form}
      onSubmit={submit}
      className="my-4 space-y-4 rounded-2xl bg-card shadow-soft p-4"
    >
      <fieldset disabled={busy || done} className="min-w-0 space-y-4">
        {fields.map((f) => (
          <label key={f.name} className="block text-sm">
            {f.label}
            {f.options ? (
              <select
                name={f.name}
                required
                className="mt-2 w-full rounded-xl border p-3"
                defaultValue=""
              >
                <option value="">{t("Выберите")}</option>
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                name={f.name}
                type={f.type || "text"}
                required
                maxLength={80}
                inputMode={f.name === "amountKzt" ? "decimal" : undefined}
                className="mt-2 w-full rounded-xl border p-3"
              />
            )}
          </label>
        ))}
        <label className="flex gap-2 text-sm">
          <input type="checkbox" required />{" "}
          {t("Подтверждаю данные и действие.")}
        </label>
        <Button
          type="submit"
          className="h-auto min-h-11 max-w-full whitespace-normal"
        >
          {label}
        </Button>
      </fieldset>
      <p role="status" className="text-sm">
        {message}
      </p>
      {done && repeatable && (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            key.current = null;
            setDone(false);
            setMessage("");
            form.current?.reset();
          }}
        >
          {t("Новая операция")}
        </Button>
      )}
    </form>
  );
}

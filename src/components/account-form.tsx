"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { phoneSchema, formatPhone } from "@/modules/auth/phone";
export function AccountForm({
  user,
}: {
  user: {
    name: string;
    role: string;
    phone: string | null;
    city: string | null;
    deletionRequest: { status: string } | null;
  };
}) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function post(action: string, body: unknown) {
    setBusy(true);
    try {
      const response = await fetch(`/api/auth/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setMessage((await response.json()).message);
      if (response.ok) {
        if (action === "logout") router.push("/login");
        router.refresh();
      }
    } catch {
      setMessage("Не удалось связаться с сервером.");
    } finally {
      setBusy(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const phone = phoneSchema.safeParse(data.get("phone"));
    if (!phone.success) {
      setMessage(phone.error.issues[0]!.message);
      return;
    }
    void post("profile", {
      phone: phone.data,
      city: data.get("city"),
    });
  }
  const input = "mt-2 block w-full rounded-xl border bg-card p-3";
  return (
    <div className="mt-6 space-y-8">
      <form onSubmit={save} className="space-y-4">
        {user.role === "TEACHER" && (
          <div>
            <p>Публичное имя</p>
            <p className="mt-2 rounded-xl bg-muted p-3 font-semibold break-words">
              {user.name}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Имя меняется в{" "}
              <Link
                className="font-semibold text-primary-ink underline"
                href="/teacher#public-profile"
              >
                публичном профиле
              </Link>{" "}
              и после проверки обновляется везде.
            </p>
          </div>
        )}
        <label className="block">
          Контактный телефон / WhatsApp
          <input
            className={input}
            name="phone"
            type="tel"
            placeholder="+7 7XX XXX XX XX"
            defaultValue={user.phone || ""}
            maxLength={50}
            onBlur={(e) => {
              const parsed = phoneSchema.safeParse(e.currentTarget.value);
              e.currentTarget.setCustomValidity(
                parsed.success ? "" : parsed.error.issues[0]!.message,
              );
              if (parsed.success)
                e.currentTarget.value = formatPhone(parsed.data);
            }}
            onInput={(e) => e.currentTarget.setCustomValidity("")}
          />
        </label>
        <label className="block">
          Город — необязательно
          <input
            className={input}
            name="city"
            defaultValue={user.city || ""}
            maxLength={80}
          />
        </label>
        <Button disabled={busy}>Сохранить профиль</Button>
      </form>
      <p role="status" aria-live="polite">
        {message}
      </p>
      <section className="border-t pt-6">
        <h2 className="text-lg font-semibold">Удаление аккаунта</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Запрос рассматривается отдельно. Финансовые и обязательные записи не
          удаляются автоматически. Данные детей не указывайте.
        </p>
        {user.deletionRequest ? (
          <p className="mt-3">Запрос удаления зарегистрирован.</p>
        ) : (
          <form
            className="mt-4 space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void post("delete-request", { confirm: true });
            }}
          >
            <label className="flex gap-2">
              <input type="checkbox" required />
              Подтверждаю запрос удаления своего аккаунта
            </label>
            <Button variant="outline" disabled={busy}>
              Запросить удаление
            </Button>
          </form>
        )}
      </section>
      <Button
        variant="outline"
        disabled={busy}
        onClick={() => void post("logout", {})}
      >
        Выйти из аккаунта
      </Button>
    </div>
  );
}

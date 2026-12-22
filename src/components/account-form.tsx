"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { phoneSchema, formatPhone } from "@/modules/auth/phone";
import { useI18n } from "@/i18n/client";
import { LANG_HINT } from "@/i18n/core";
import { rich } from "@/i18n/rich";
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
  const { t, lp, locale } = useI18n();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function post(action: string, body: unknown) {
    setBusy(true);
    try {
      const response = await fetch(`/api/auth/${action}`, {
        method: "POST",
        // Язык страницы: сообщение ответа придёт на нём.
        headers: { "Content-Type": "application/json", [LANG_HINT]: locale },
        body: JSON.stringify(body),
      });
      setMessage((await response.json()).message);
      if (response.ok) {
        if (action === "logout") router.push(lp("/login"));
        router.refresh();
      }
    } catch {
      setMessage(t("Не удалось связаться с сервером."));
    } finally {
      setBusy(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const phone = phoneSchema.safeParse(data.get("phone"));
    if (!phone.success) {
      // Текст phoneSchema (src/modules/auth/phone.ts) — ключ клиентского словаря.
      setMessage(t(phone.error.issues[0]!.message));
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
            <p>{t("Публичное имя")}</p>
            <p className="mt-2 rounded-xl bg-muted p-3 font-semibold break-words">
              {user.name}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {rich(
                t(
                  "Имя меняется в {profile} и после проверки обновляется везде.",
                ),
                {
                  profile: (
                    <Link
                      className="font-semibold text-primary-ink underline"
                      href={lp("/teacher#public-profile")}
                    >
                      {t("публичном профиле")}
                    </Link>
                  ),
                },
              )}
            </p>
          </div>
        )}
        <label className="block">
          {t("Контактный телефон / WhatsApp")}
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
                parsed.success ? "" : t(parsed.error.issues[0]!.message),
              );
              if (parsed.success)
                e.currentTarget.value = formatPhone(parsed.data);
            }}
            onInput={(e) => e.currentTarget.setCustomValidity("")}
          />
        </label>
        <label className="block">
          {t("Город — необязательно")}
          <input
            className={input}
            name="city"
            defaultValue={user.city || ""}
            maxLength={80}
          />
        </label>
        <Button disabled={busy}>{t("Сохранить профиль")}</Button>
      </form>
      <p role="status" aria-live="polite">
        {message}
      </p>
      <section className="border-t pt-6">
        <h2 className="text-lg font-semibold">{t("Удаление аккаунта")}</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {t(
            "Мы удалим ваши данные в течение 30 дней после запроса, вернуть аккаунт будет нельзя. Заявки и участие родителя отменятся, его отзывы удалятся. Преподавателю нужно сначала завершить участие учеников и оплатить комиссию. Финансовые записи сохраняются для налогового учёта.",
          )}
        </p>
        {user.deletionRequest ? (
          <p className="mt-3">
            {user.deletionRequest.status === "REJECTED"
              ? t("Запрос удаления отклонён. Напишите в поддержку.")
              : t("Запрос удаления зарегистрирован.")}
          </p>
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
              {t("Подтверждаю запрос удаления своего аккаунта")}
            </label>
            <Button variant="outline" disabled={busy}>
              {t("Запросить удаление")}
            </Button>
          </form>
        )}
      </section>
      <Button
        variant="outline"
        disabled={busy}
        onClick={() => void post("logout", {})}
      >
        {t("Выйти из аккаунта")}
      </Button>
    </div>
  );
}

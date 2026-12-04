"use client";
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { useI18n } from "@/i18n/client";
import { LANG_HINT } from "@/i18n/core";
// The authenticator secret is enrolled by the operator (npm run admin:operator --
// enroll-mfa); this page only checks codes. It never receives or shows the secret.
export function MfaForm() {
  const [ready, setReady] = useState(false),
    [configured, setConfigured] = useState(false),
    [done, setDone] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const { t, lp, locale } = useI18n();
  async function request(input: { action: string; code?: string }) {
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/auth/mfa", {
        method: "POST",
        headers: { "Content-Type": "application/json", [LANG_HINT]: locale },
        body: JSON.stringify(input),
      });
      const data = await r.json();
      if (!r.ok) {
        setError(data.message);
        return;
      }
      if (input.action === "start") {
        setConfigured(Boolean(data.configured));
        setReady(true);
      } else setDone(true);
    } catch {
      setError(t("Проверьте соединение и повторите попытку."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {t(
          "Подтвердите вход кодом из приложения-аутентификатора. Это защищает доступ к управлению платформой.",
        )}
      </p>
      <StatusBadge tone={done ? "success" : "pending"}>
        {done
          ? t("Подтверждено")
          : ready && !configured
            ? t("Не настроено")
            : t("Требуется подтверждение")}
      </StatusBadge>
      {!ready && (
        <Button
          className="block"
          disabled={busy}
          onClick={() => request({ action: "start" })}
        >
          {t("Настроить или подтвердить второй фактор")}
        </Button>
      )}
      {ready && !configured && (
        <p>
          {t(
            "Второй фактор для этой учётной записи ещё не настроен. Его настраивает оператор Synyp: ключ для приложения-аутентификатора и резервные коды передаются вам вне сайта.",
          )}
        </p>
      )}
      {ready && configured && !done && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const code = String(new FormData(form).get("code"));
            form.reset();
            void request({ action: "verify", code });
          }}
        >
          <label>
            {t("Код приложения или резервный код")}
            <input
              required
              name="code"
              autoComplete="one-time-code"
              maxLength={24}
              className="mt-2 block w-full rounded-xl border bg-card p-3 text-lg tracking-widest focus-visible:outline-2 focus-visible:outline-primary"
            />
          </label>
          <Button disabled={busy}>
            {busy ? t("Проверяем…") : t("Проверить код")}
          </Button>
        </form>
      )}
      {done && (
        <Link href={lp("/admin")}>{t("Открыть панель администратора")}</Link>
      )}
      <p role="status">{error}</p>
    </div>
  );
}

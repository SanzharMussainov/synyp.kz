"use client";
import { useState } from "react";
import Link from "next/link";
export function MfaForm() {
  const [secret, setSecret] = useState(""),
    [codes, setCodes] = useState<string[]>([]),
    [ready, setReady] = useState(false),
    [done, setDone] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function request(input: { action: string; code?: string }) {
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/auth/mfa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await r.json();
      if (!r.ok) {
        setError(data.message);
        return;
      }
      if (input.action === "start") {
        setSecret(data.secret || "");
        setReady(true);
      } else {
        setSecret("");
        setCodes(data.recoveryCodes || []);
        setDone(true);
      }
    } catch {
      setError("Проверьте соединение и повторите попытку.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      {!ready && (
        <button disabled={busy} onClick={() => request({ action: "start" })}>
          Настроить или подтвердить второй фактор
        </button>
      )}
      {ready && !done && (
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
          {secret && (
            <p>
              Добавьте в приложение-аутентификатор ключ Synyp вручную. Выберите
              TOTP, 6 цифр, 30 секунд, SHA-1. Ключ:{" "}
              <code data-testid="mfa-secret">{secret}</code>
            </p>
          )}
          <label>
            Код приложения или резервный код
            <input
              required
              name="code"
              autoComplete="one-time-code"
              maxLength={24}
              className="block border p-2"
            />
          </label>
          <button disabled={busy}>Проверить код</button>
        </form>
      )}
      {codes.length > 0 && (
        <section>
          <h2>Сохраните резервные коды</h2>
          <p>Каждый код доступен один раз. Сохраните их отдельно от пароля.</p>
          <ul>
            {codes.map((c) => (
              <li key={c}>
                <code>{c}</code>
              </li>
            ))}
          </ul>
        </section>
      )}
      {done && <Link href="/admin">Открыть панель администратора</Link>}
      <p role="status">{error}</p>
    </div>
  );
}

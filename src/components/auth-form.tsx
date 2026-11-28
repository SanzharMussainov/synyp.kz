"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { safeReturnPath } from "@/lib/return-path";

type Mode =
  | "register"
  | "login"
  | "forgot-password"
  | "resend-verification"
  | "verify-email"
  | "reset-password";
const titles: Record<Mode, string> = {
  register: "Создать аккаунт",
  login: "Войти",
  "forgot-password": "Восстановить пароль",
  "resend-verification": "Повторить письмо подтверждения",
  "verify-email": "Подтвердить email",
  "reset-password": "Установить новый пароль",
};
const fieldClass =
  "mt-2 block w-full rounded-xl border border-input bg-card px-3 py-3 text-base focus:outline-2 focus:outline-primary";
export function AuthForm({
  mode,
  initialRole = "PARENT",
}: {
  mode: Mode;
  initialRole?: "PARENT" | "TEACHER";
}) {
  const [role, setRole] = useState<string>(initialRole);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const data = new FormData(event.currentTarget);
    const body: Record<string, unknown> = {};
    if (
      ["register", "login", "forgot-password", "resend-verification"].includes(
        mode,
      )
    )
      body.email = data.get("email");
    if (["register", "login", "reset-password"].includes(mode))
      body.password = data.get("password");
    if (mode === "register") {
      body.role = role;
      body.consent = data.get("consent") === "on";
      if (data.get("displayName")) body.displayName = data.get("displayName");
    }
    if (mode === "verify-email" || mode === "reset-password")
      body.token =
        new URLSearchParams(window.location.hash.slice(1)).get("token") || "";
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      setMessage(result.message);
      if (response.ok && mode === "login") {
        router.push(
          safeReturnPath(
            new URLSearchParams(window.location.search).get("next"),
          ) ||
            result.cabinet ||
            "/account",
        );
        router.refresh();
      }
      if (response.ok && (mode === "verify-email" || mode === "reset-password"))
        window.history.replaceState(null, "", window.location.pathname);
    } catch {
      setMessage(
        "Нет связи с сервером. Проверьте интернет и повторите попытку. Если сайт не открывается совсем, попробуйте позже.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="space-y-5">
      <h1 className="text-3xl font-black">{titles[mode]}</h1>
      {["register", "login", "forgot-password", "resend-verification"].includes(
        mode,
      ) && (
        <label className="block">
          Email
          <input
            className={fieldClass}
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
          />
        </label>
      )}
      {["register", "login", "reset-password"].includes(mode) && (
        <label className="block">
          Пароль
          <input
            className={fieldClass}
            name="password"
            type="password"
            autoComplete={
              mode === "login" ? "current-password" : "new-password"
            }
            minLength={mode === "login" ? 1 : 12}
            maxLength={128}
            required
          />
          {mode !== "login" && (
            <span className="text-sm text-muted-foreground">
              От 12 до 128 символов.
            </span>
          )}
        </label>
      )}
      {mode === "register" && (
        <>
          <label className="block">
            Тип аккаунта
            <select
              className={fieldClass}
              value={role}
              onChange={(event) => setRole(event.target.value)}
            >
              <option value="PARENT">Родитель</option>
              <option value="TEACHER">Преподаватель</option>
            </select>
          </label>
          {
            <label className="block">
              {role === "TEACHER"
                ? "Публичное имя"
                : "Ваше имя — необязательно"}
              <input
                className={fieldClass}
                name="displayName"
                minLength={2}
                maxLength={80}
                autoComplete="name"
                required={role === "TEACHER"}
              />
              <span className="text-sm text-muted-foreground">
                Можно использовать русские и казахские буквы: Александр,
                Айгерім, Әлихан. Укажите имя взрослого.
              </span>
            </label>
          }
          <label className="flex items-start gap-3 text-sm leading-relaxed">
            <input
              name="consent"
              type="checkbox"
              required
              className="mt-1 size-4 shrink-0"
            />
            <span>
              Я согласен на обработку моих данных по{" "}
              <Link className="underline" href="/privacy" target="_blank">
                политике приватности
              </Link>{" "}
              и принимаю{" "}
              <Link className="underline" href="/terms" target="_blank">
                условия использования
              </Link>
              . Не указывайте данные детей.
            </span>
          </label>
        </>
      )}
      {mode === "verify-email" && (
        <p>
          Нажмите кнопку для подтверждения адреса. Ссылка из письма используется
          один раз.
        </p>
      )}
      <Button disabled={busy} size="lg" className="w-full" type="submit">
        {busy ? "Подождите…" : titles[mode]}
      </Button>
      <p role="status" aria-live="polite" className="text-sm leading-relaxed">
        {message}
      </p>
      <nav
        aria-label="Доступ к аккаунту"
        className="flex flex-wrap gap-4 text-sm font-semibold text-primary-hover underline"
      >
        <Link href="/login">Вход</Link>
        <Link href="/register">Регистрация</Link>
        <Link href="/forgot-password">Забыли пароль?</Link>
        <Link href="/resend-verification">Подтвердить почту</Link>
      </nav>
    </form>
  );
}

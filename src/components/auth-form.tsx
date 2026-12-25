"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { registrationReturnPath, safeReturnPath } from "@/lib/return-path";
import { useI18n } from "@/i18n/client";
import { LANG_HINT, msg } from "@/i18n/core";
import { rich } from "@/i18n/rich";

type Mode =
  | "register"
  | "login"
  | "forgot-password"
  | "resend-verification"
  | "verify-email"
  | "reset-password";
const titles: Record<Mode, string> = {
  register: msg("Создать аккаунт"),
  login: msg("Войти"),
  "forgot-password": msg("Восстановить пароль"),
  "resend-verification": msg("Повторить письмо подтверждения"),
  "verify-email": msg("Подтвердить email"),
  "reset-password": msg("Установить новый пароль"),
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
  const { t, lp, locale } = useI18n();
  const [role, setRole] = useState<string>(initialRole);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);
  // Откуда человек пришёл: проходит через регистрацию, письмо и вход до формы заявки.
  const next = safeReturnPath(useSearchParams().get("next"));
  const applying = !!registrationReturnPath(next);
  const withNext = (path: string) =>
    lp(next ? `${path}?next=${encodeURIComponent(next)}` : path);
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
    if (["register", "resend-verification"].includes(mode) && next)
      body.next = next;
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
        // Язык страницы: сообщение ответа придёт на нём.
        headers: { "Content-Type": "application/json", [LANG_HINT]: locale },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      setMessage(result.message);
      if (response.ok && mode === "login") {
        // Адрес из ?next= уже на языке страницы, кабинет — без языка.
        router.push(next || lp(result.cabinet || "/account"));
        router.refresh();
      }
      if (response.ok && (mode === "verify-email" || mode === "reset-password"))
        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.search,
        );
      if (response.ok && mode === "verify-email") setVerified(true);
    } catch {
      setMessage(
        t(
          "Нет связи с сервером. Проверьте интернет и повторите попытку. Если сайт не открывается совсем, попробуйте позже.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="space-y-5">
      <h1 className="text-3xl font-black">{t(titles[mode])}</h1>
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
          {t("Пароль")}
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
              {t("От 12 до 128 символов.")}
            </span>
          )}
        </label>
      )}
      {mode === "register" && (
        <>
          <label className="block">
            {t("Тип аккаунта")}
            <select
              className={fieldClass}
              value={role}
              onChange={(event) => setRole(event.target.value)}
            >
              <option value="PARENT">{t("Родитель")}</option>
              <option value="TEACHER">{t("Преподаватель")}</option>
            </select>
          </label>
          {
            <label className="block">
              {role === "TEACHER"
                ? t("Публичное имя")
                : t("Ваше имя — необязательно")}
              <input
                className={fieldClass}
                name="displayName"
                minLength={2}
                maxLength={80}
                autoComplete="name"
                required={role === "TEACHER"}
              />
              <span className="text-sm text-muted-foreground">
                {t(
                  "Можно использовать русские и казахские буквы: Александр, Айгерім, Әлихан. Укажите имя взрослого.",
                )}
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
              {rich(
                t(
                  "Я согласен на обработку моих данных по {privacy} и принимаю {terms}. Не указывайте данные детей.",
                ),
                {
                  privacy: (
                    <Link
                      className="underline"
                      href={lp("/privacy")}
                      target="_blank"
                    >
                      {t("политике приватности")}
                    </Link>
                  ),
                  terms: (
                    <Link
                      className="underline"
                      href={lp("/terms")}
                      target="_blank"
                    >
                      {t("условия использования")}
                    </Link>
                  ),
                },
              )}
            </span>
          </label>
        </>
      )}
      {mode === "verify-email" && !verified && (
        <p>
          {t(
            "Нажмите кнопку для подтверждения адреса. Ссылка из письма используется один раз.",
          )}
        </p>
      )}
      {/* После подтверждения кнопка больше не нужна: дальше — вход. */}
      {!verified && (
        <Button disabled={busy} size="lg" className="w-full" type="submit">
          {busy ? t("Подождите…") : t(titles[mode])}
        </Button>
      )}
      <p role="status" aria-live="polite" className="text-sm leading-relaxed">
        {message}
      </p>
      {verified && (
        <Button asChild size="lg" className="w-full">
          <Link href={withNext("/login")}>
            {applying ? t("Войти и подать заявку") : t("Войти")}
          </Link>
        </Button>
      )}
      <nav
        aria-label={t("Доступ к аккаунту")}
        className="flex flex-wrap gap-4 text-sm font-semibold text-primary-hover underline"
      >
        {/* Без ссылки на саму открытую страницу. */}
        {[
          ["login", t("Вход")],
          ["register", t("Регистрация")],
          ["forgot-password", t("Забыли пароль?")],
          ["resend-verification", t("Подтвердить почту")],
        ]
          .filter(([page]) => page !== mode)
          .map(([page, label]) => (
            <Link key={page} href={withNext(`/${page}`)}>
              {label}
            </Link>
          ))}
      </nav>
    </form>
  );
}

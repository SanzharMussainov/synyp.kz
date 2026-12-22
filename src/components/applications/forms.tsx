"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import { LANG_HINT } from "@/i18n/core";
import { rich } from "@/i18n/rich";
const field = "mt-2 block w-full rounded-xl border bg-card p-3 text-base";
function useCommand() {
  const { t, lp, locale } = useI18n();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const router = useRouter();
  async function send(body: unknown, go = false) {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/applications", {
        method: "POST",
        // Язык страницы: сообщение ответа придёт на нём.
        headers: { "Content-Type": "application/json", [LANG_HINT]: locale },
        body: JSON.stringify(body),
      });
      const result = await res.json();
      setMessage(result.message);
      if (res.ok) {
        if (go) router.push(lp(`/parent/applications/${result.id}`));
        router.refresh();
      }
    } catch {
      setMessage(
        t(
          "Не удалось связаться с сервером. Повторите запрос: одинаковый запрос не создаст дубль.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return { busy, message, send };
}
export function ApplicationForm({
  groupId,
  revisionId,
  levels,
  needsPhone = false,
  city = "",
}: {
  groupId: string;
  revisionId: string;
  /** Names already translated by the server page. */
  levels: { id: string; name: string }[];
  /** No contact phone in the profile yet: ask for it here, not after a failed submit. */
  needsPhone?: boolean;
  city?: string;
}) {
  const { t, locale } = useI18n();
  const { busy, message, send } = useCommand();
  const [phoneMessage, setPhoneMessage] = useState("");
  const [phoneSaved, setPhoneSaved] = useState(false);
  const requestId = useRef<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    requestId.current ??= crypto.randomUUID();
    const f = new FormData(e.currentTarget);
    setPhoneMessage("");
    if (needsPhone && !phoneSaved) {
      try {
        const res = await fetch("/api/auth/profile", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            [LANG_HINT]: locale,
          },
          body: JSON.stringify({ phone: String(f.get("phone") ?? ""), city }),
        });
        if (!res.ok) {
          setPhoneMessage((await res.json()).message);
          return;
        }
        setPhoneSaved(true);
      } catch {
        setPhoneMessage(t("Не удалось сохранить телефон. Повторите попытку."));
        return;
      }
    }
    await send(
      {
        action: "apply",
        groupId,
        revisionId,
        requestId: requestId.current,
        educationLevelId: f.get("level") || "",
        contactConsent: f.get("consent") === "on",
      },
      true,
    );
  }
  return (
    <form
      onSubmit={submit}
      className="mt-6 space-y-5 rounded-2xl bg-card shadow-soft p-6"
    >
      {needsPhone && !phoneSaved && (
        <label className="block text-sm">
          {t("Ваш телефон с WhatsApp")}
          <input
            name="phone"
            type="tel"
            required
            inputMode="tel"
            autoComplete="tel"
            placeholder="+7 7XX XXX XX XX"
            className={field}
          />
          <span className="mt-1 block text-muted-foreground">
            {t(
              "Сохранится в профиле. Преподаватель увидит его только после одобрения.",
            )}
          </span>
        </label>
      )}
      <label className="block text-sm">
        {t("Класс или уровень ребёнка (необязательно)")}
        <select name="level" className={field}>
          <option value="">{t("Не указывать")}</option>
          {levels.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      <p className="text-sm text-muted-foreground">
        {t(
          "Одна заявка — одно место. Имя, возраст и другие персональные данные ребёнка не нужны. Заявка не резервирует место: оно выделяется при одобрении преподавателем.",
        )}
      </p>
      <label className="flex items-start gap-3 text-sm leading-relaxed">
        <input
          name="consent"
          type="checkbox"
          required
          className="mt-1 size-5 shrink-0 accent-primary"
        />
        {t(
          "Мне есть 18 лет, я подаю заявку за своего ребёнка как родитель или законный представитель либо за себя. Я согласен: преподаватель сразу видит моё имя, если оно указано, и выбранный класс или уровень, а после одобрения — мой подтверждённый email и телефон, если он указан в профиле. Мне откроются его контакты. Доступ сохраняется во время участия, включая ожидание отмены, и закрывается после завершения.",
        )}
      </label>
      <Button type="submit" disabled={busy}>
        {busy ? t("Отправляем…") : t("Отправить заявку")}
      </Button>
      <p role="status" className="text-sm">
        {phoneMessage || message}
      </p>
    </form>
  );
}
/** Application without an account: name and WhatsApp; status is not tracked. */
export function GuestApplicationForm({
  groupId,
  revisionId,
  levels,
}: {
  groupId: string;
  revisionId: string;
  /** Names already translated by the server page. */
  levels: { id: string; name: string }[];
}) {
  const { t, lp, locale } = useI18n();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [sent, setSent] = useState(false);
  const requestId = useRef<string | null>(null);
  // Форма исчезает вместе с кнопкой «Отправить»: фокус переходит на итог, иначе он
  // теряется, а экранный диктор не читает новый блок role="status".
  const done = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (sent) done.current?.focus();
  }, [sent]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    requestId.current ??= crypto.randomUUID();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/guest-applications", {
        method: "POST",
        headers: { "Content-Type": "application/json", [LANG_HINT]: locale },
        body: JSON.stringify({
          groupId,
          revisionId,
          requestId: requestId.current,
          educationLevelId: f.get("level") || "",
          name: String(f.get("name") ?? ""),
          phone: String(f.get("phone") ?? ""),
          consent: f.get("consent") === "on",
          website: String(f.get("hp_extra") ?? ""),
        }),
      });
      const result = await res.json();
      setMessage(result.message);
      if (res.ok) setSent(true);
    } catch {
      setMessage(
        t(
          "Не удалось связаться с сервером. Повторите: одинаковый запрос не создаст вторую заявку.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  if (sent)
    return (
      <div
        ref={done}
        tabIndex={-1}
        role="status"
        className="mt-6 rounded-2xl bg-mint p-6 text-mint-ink shadow-soft"
      >
        <p className="text-lg font-bold">{message}</p>
        <p className="mt-3 text-sm">
          {t(
            "Статус этой заявки на сайте не виден. Чтобы следить за заявками, зарегистрируйтесь — следующие заявки будут в вашем кабинете.",
          )}
        </p>
        <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
          <Link href={lp("/groups")} className="underline">
            {t("Посмотреть другие группы")}
          </Link>
          <Link href={lp("/register")} className="underline">
            {t("Зарегистрироваться")}
          </Link>
        </p>
      </div>
    );
  return (
    <form
      onSubmit={submit}
      className="mt-6 space-y-5 rounded-2xl bg-card p-6 shadow-soft"
    >
      <label className="block text-sm">
        {t("Ваше имя")}
        <input
          name="name"
          required
          minLength={2}
          maxLength={60}
          autoComplete="given-name"
          className={field}
        />
      </label>
      <label className="block text-sm">
        {t("Телефон с WhatsApp")}
        <input
          name="phone"
          type="tel"
          required
          inputMode="tel"
          autoComplete="tel"
          placeholder="+7 7XX XXX XX XX"
          className={field}
        />
      </label>
      <label className="block text-sm">
        {t("Класс или уровень ребёнка (необязательно)")}
        <select name="level" className={field}>
          <option value="">{t("Не указывать")}</option>
          {levels.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      {/* Ловушка для ботов: человек это поле не видит. */}
      <div aria-hidden className="hidden">
        <label>
          {t("Сайт")}
          <input name="hp_extra" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <p className="text-sm text-muted-foreground">
        {t(
          "Одна заявка — одно место. Имя, возраст и другие данные ребёнка не нужны. Место выделяется, когда преподаватель одобрит заявку.",
        )}
      </p>
      <label className="flex items-start gap-3 text-sm leading-relaxed">
        <input
          name="consent"
          type="checkbox"
          required
          className="mt-1 size-5 shrink-0 accent-primary"
        />
        <span>
          {rich(
            t(
              "Мне есть 18 лет, я подаю заявку за своего ребёнка как родитель или законный представитель либо за себя. Я согласен: преподаватель видит моё имя и выбранный класс или уровень сразу, а телефон — только если одобрит заявку, чтобы написать мне в WhatsApp. Я принимаю {terms}; данные обрабатываются по {privacy}.",
            ),
            {
              terms: (
                <Link
                  href={lp("/terms")}
                  className="font-semibold text-primary-ink underline"
                >
                  {t("условия")}
                </Link>
              ),
              privacy: (
                <Link
                  href={lp("/privacy")}
                  className="font-semibold text-primary-ink underline"
                >
                  {t("политике приватности")}
                </Link>
              ),
            },
          )}
        </span>
      </label>
      <Button type="submit" disabled={busy}>
        {busy ? t("Отправляем…") : t("Отправить заявку")}
      </Button>
      <p role="status" className="text-sm">
        {message}
      </p>
    </form>
  );
}
export function PlannedLessonForm({
  id,
  version,
  date,
}: {
  id: string;
  version: number;
  date?: string;
}) {
  const { t } = useI18n();
  const { busy, message, send } = useCommand();
  return (
    <form
      className="my-6 rounded-2xl bg-card shadow-soft p-5"
      onSubmit={(event) => {
        event.preventDefault();
        void send({
          action: "plan-first-lesson",
          id,
          version,
          date: String(new FormData(event.currentTarget).get("date")),
        });
      }}
    >
      <label className="block font-medium">
        {t("Запланированное первое занятие")}
        <input
          className={field}
          type="date"
          name="date"
          required
          defaultValue={date}
        />
      </label>
      <p className="my-3 text-sm text-muted-foreground">
        {t(
          "Это план занятий. Комиссия появится только по фактически проведённым и подтверждённым оплаченным занятиям.",
        )}
      </p>
      <Button disabled={busy}>
        {busy ? t("Сохраняем…") : t("Сохранить дату занятия")}
      </Button>
      {message && (
        <p role="status" className="mt-3 text-sm">
          {message}
        </p>
      )}
    </form>
  );
}
export function ApplicationActions({
  id,
  version,
  status,
  enrollment,
  role,
  reasons,
}: {
  id: string;
  version: number;
  status: string;
  enrollment: string | null;
  role: "PARENT" | "TEACHER";
  /** Причины по коду, уже на языке страницы (их переводит сервер). */
  reasons: Record<string, string>;
}) {
  const { t } = useI18n();
  const { busy, message, send } = useCommand();
  const [reason, setReason] = useState(""),
    [confirm, setConfirm] = useState<string | null>(null);
  const actions: { action: string; label: string; reason: boolean }[] = [];
  if (status === "PENDING") {
    if (role === "PARENT")
      actions.push({
        action: "cancel-pending",
        label: t("Отменить заявку"),
        reason: false,
      });
    else
      actions.push(
        {
          action: "approve",
          label: t("Одобрить и выделить место"),
          reason: false,
        },
        { action: "reject", label: t("Отклонить заявку"), reason: true },
      );
  }
  if (status === "APPROVED" && enrollment === "ACTIVE")
    actions.push(
      role === "PARENT"
        ? {
            action: "request-cancellation",
            label: t("Запросить отмену участия"),
            reason: true,
          }
        : { action: "complete", label: t("Завершить участие"), reason: true },
    );
  if (role === "TEACHER" && enrollment === "CANCELLATION_REQUESTED")
    actions.push({
      action: "confirm-cancellation",
      label: t("Подтвердить отмену и освободить место"),
      reason: true,
    });
  return (
    <section className="mt-6 rounded-2xl bg-card shadow-soft p-6">
      <h2 className="text-xl font-semibold">{t("Действия")}</h2>
      {actions.some((a) => a.reason) && (
        <label className="mt-4 block text-sm">
          {t("Причина для отмены, отклонения или завершения")}
          <select
            className={field}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          >
            <option value="">{t("Выберите причину")}</option>
            {Object.entries(reasons).map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="mt-5 flex flex-wrap gap-3">
        {actions.map((a) => (
          <Button
            key={a.action}
            disabled={busy || (a.reason && !reason)}
            variant={a.action === "approve" ? "default" : "outline"}
            onClick={() => setConfirm(a.action)}
          >
            {a.label}
          </Button>
        ))}
      </div>
      {confirm && (
        <div className="mt-4 rounded-xl bg-muted p-4">
          <p className="mb-4 text-sm">
            {confirm === "approve"
              ? t(
                  "При одобрении будет выделено одно место и откроются контакты. Сверьте условия и уровень заявки.",
                )
              : confirm === "request-cancellation"
                ? t("Место останется занятым до подтверждения преподавателем.")
                : t(
                    "Подтвердите действие. При завершении или подтверждении отмены контакты закроются, история участия сохранится.",
                  )}
          </p>
          <Button
            disabled={busy}
            onClick={() => {
              const action = actions.find((a) => a.action === confirm);
              if (action)
                void send({
                  action: action.action,
                  id,
                  version,
                  ...(action.reason ? { reason } : {}),
                });
            }}
          >
            {t("Подтвердить")}
          </Button>
          <Button
            className="ml-3"
            variant="outline"
            disabled={busy}
            onClick={() => setConfirm(null)}
          >
            {t("Назад")}
          </Button>
        </div>
      )}
      {!actions.length && (
        <p className="mt-3 text-sm text-muted-foreground">
          {t("Сейчас нет доступных действий. История заявки сохранена.")}
        </p>
      )}
      <p role="status" className="mt-3 text-sm">
        {message}
      </p>
    </section>
  );
}

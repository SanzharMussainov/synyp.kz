"use client";
import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { reasonText } from "@/modules/applications/presentation";
const field = "mt-2 block w-full rounded-xl border bg-card p-3 text-base";
function useCommand() {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const router = useRouter();
  async function send(body: unknown, go = false) {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await res.json();
      setMessage(result.message);
      if (res.ok) {
        if (go) router.push(`/parent/applications/${result.id}`);
        router.refresh();
      }
    } catch {
      setMessage(
        "Не удалось связаться с сервером. Повторите запрос: одинаковый запрос не создаст дубль.",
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
  levels: { id: string; name: string }[];
  /** No contact phone in the profile yet: ask for it here, not after a failed submit. */
  needsPhone?: boolean;
  city?: string;
}) {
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
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: String(f.get("phone") ?? ""), city }),
        });
        if (!res.ok) {
          setPhoneMessage((await res.json()).message);
          return;
        }
        setPhoneSaved(true);
      } catch {
        setPhoneMessage("Не удалось сохранить телефон. Повторите попытку.");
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
          Ваш телефон с WhatsApp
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
            Сохранится в профиле. Преподаватель увидит его только после
            одобрения.
          </span>
        </label>
      )}
      <label className="block text-sm">
        Класс или уровень ребёнка (необязательно)
        <select name="level" className={field}>
          <option value="">Не указывать</option>
          {levels.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      <p className="text-sm text-muted-foreground">
        Одна заявка — одно место. Имя, возраст и другие персональные данные
        ребёнка не нужны. Заявка не резервирует место: оно выделяется при
        одобрении преподавателем.
      </p>
      <label className="flex items-start gap-3 text-sm leading-relaxed">
        <input
          name="consent"
          type="checkbox"
          required
          className="mt-1 size-5 shrink-0 accent-primary"
        />
        Я согласен: после одобрения преподаватель увидит мой подтверждённый
        email и телефон, если он указан в профиле. Мне откроются его контакты.
        Доступ сохраняется во время участия, включая ожидание отмены, и
        закрывается после завершения.
      </label>
      <Button type="submit" disabled={busy}>
        {busy ? "Отправляем…" : "Отправить заявку"}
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
  levels: { id: string; name: string }[];
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [sent, setSent] = useState(false);
  const requestId = useRef<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    requestId.current ??= crypto.randomUUID();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/guest-applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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
        "Не удалось связаться с сервером. Повторите: одинаковый запрос не создаст вторую заявку.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (sent)
    return (
      <div
        role="status"
        className="mt-6 rounded-2xl bg-mint p-6 text-mint-ink shadow-soft"
      >
        <p className="text-lg font-bold">{message}</p>
        <p className="mt-3 text-sm">
          Статус этой заявки на сайте не виден. Чтобы следить за заявками,
          зарегистрируйтесь — следующие заявки будут в вашем кабинете.
        </p>
        <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
          <Link href="/groups" className="underline">
            Посмотреть другие группы
          </Link>
          <Link href="/register" className="underline">
            Зарегистрироваться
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
        Ваше имя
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
        Телефон с WhatsApp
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
        Класс или уровень ребёнка (необязательно)
        <select name="level" className={field}>
          <option value="">Не указывать</option>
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
          Сайт
          <input name="hp_extra" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <p className="text-sm text-muted-foreground">
        Одна заявка — одно место. Имя, возраст и другие данные ребёнка не нужны.
        Место выделяется, когда преподаватель одобрит заявку.
      </p>
      <label className="flex items-start gap-3 text-sm leading-relaxed">
        <input
          name="consent"
          type="checkbox"
          required
          className="mt-1 size-5 shrink-0 accent-primary"
        />
        <span>
          Я согласен: преподаватель видит моё имя сразу, а телефон — только если
          одобрит заявку, чтобы написать мне в WhatsApp. Я принимаю{" "}
          <Link
            href="/terms"
            className="font-semibold text-primary-ink underline"
          >
            условия
          </Link>
          ; данные обрабатываются по{" "}
          <Link
            href="/privacy"
            className="font-semibold text-primary-ink underline"
          >
            политике приватности
          </Link>
          .
        </span>
      </label>
      <Button type="submit" disabled={busy}>
        {busy ? "Отправляем…" : "Отправить заявку"}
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
        Запланированное первое занятие
        <input
          className={field}
          type="date"
          name="date"
          required
          defaultValue={date}
        />
      </label>
      <p className="my-3 text-sm text-muted-foreground">
        Это план занятий. Комиссия появится только по фактически проведённым и
        подтверждённым оплаченным занятиям.
      </p>
      <Button disabled={busy}>
        {busy ? "Сохраняем…" : "Сохранить дату занятия"}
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
}: {
  id: string;
  version: number;
  status: string;
  enrollment: string | null;
  role: "PARENT" | "TEACHER";
}) {
  const { busy, message, send } = useCommand();
  const [reason, setReason] = useState(""),
    [confirm, setConfirm] = useState<string | null>(null);
  const actions: { action: string; label: string; reason: boolean }[] = [];
  if (status === "PENDING") {
    if (role === "PARENT")
      actions.push({
        action: "cancel-pending",
        label: "Отменить заявку",
        reason: false,
      });
    else
      actions.push(
        {
          action: "approve",
          label: "Одобрить и выделить место",
          reason: false,
        },
        { action: "reject", label: "Отклонить заявку", reason: true },
      );
  }
  if (status === "APPROVED" && enrollment === "ACTIVE")
    actions.push(
      role === "PARENT"
        ? {
            action: "request-cancellation",
            label: "Запросить отмену участия",
            reason: true,
          }
        : { action: "complete", label: "Завершить участие", reason: true },
    );
  if (role === "TEACHER" && enrollment === "CANCELLATION_REQUESTED")
    actions.push({
      action: "confirm-cancellation",
      label: "Подтвердить отмену и освободить место",
      reason: true,
    });
  return (
    <section className="mt-6 rounded-2xl bg-card shadow-soft p-6">
      <h2 className="text-xl font-semibold">Действия</h2>
      {actions.some((a) => a.reason) && (
        <label className="mt-4 block text-sm">
          Причина для отмены, отклонения или завершения
          <select
            className={field}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          >
            <option value="">Выберите причину</option>
            {Object.entries(reasonText).map(([v, t]) => (
              <option key={v} value={v}>
                {t}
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
              ? "При одобрении будет выделено одно место и откроются контакты. Сверьте условия и уровень заявки."
              : confirm === "request-cancellation"
                ? "Место останется занятым до подтверждения преподавателем."
                : "Подтвердите действие. При завершении или подтверждении отмены контакты закроются, история участия сохранится."}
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
            Подтвердить
          </Button>
          <Button
            className="ml-3"
            variant="outline"
            disabled={busy}
            onClick={() => setConfirm(null)}
          >
            Назад
          </Button>
        </div>
      )}
      {!actions.length && (
        <p className="mt-3 text-sm text-muted-foreground">
          Сейчас нет доступных действий. История заявки сохранена.
        </p>
      )}
      <p role="status" className="mt-3 text-sm">
        {message}
      </p>
    </section>
  );
}

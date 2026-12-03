"use client";
import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Avatar, initials } from "@/components/reviews/avatar";
import { useI18n } from "@/i18n/client";
/** roleName и cabinet (адрес кабинета) SiteHeader передаёт на языке страницы. */
export function AccountMenu({
  name,
  roleName,
  cabinet,
  avatarId,
}: {
  name: string;
  roleName: string;
  cabinet: string;
  avatarId: string | null;
}) {
  const { t, lp } = useI18n();
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const root = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const id = useId(),
    router = useRouter();
  useEffect(() => {
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  function focusItem(index: number) {
    const items =
      root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]');
    if (items?.length) items[(index + items.length) % items.length]?.focus();
  }
  async function logout() {
    setBusy(true);
    setError("");
    try {
      const result = await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!result.ok) throw Error();
      setOpen(false);
      router.push(lp("/"));
      router.refresh();
    } catch {
      setError(t("Не удалось выйти. Повторите попытку."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className="relative"
      ref={root}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setOpen(false);
          trigger.current?.focus();
        }
        if (
          open &&
          ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)
        ) {
          event.preventDefault();
          const items = [
            ...root.current!.querySelectorAll<HTMLElement>('[role="menuitem"]'),
          ];
          const index = items.indexOf(document.activeElement as HTMLElement);
          focusItem(
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? items.length - 1
                : index + (event.key === "ArrowDown" ? 1 : -1),
          );
        }
      }}
    >
      <button
        ref={trigger}
        id={id}
        type="button"
        // Видимые инициалы входят в имя кнопки (WCAG 2.5.3).
        aria-label={
          initials(name)
            ? `${initials(name)} — ${t("Меню аккаунта")}`
            : t("Меню аккаунта")
        }
        aria-haspopup="menu"
        aria-expanded={open}
        className="rounded-full border-2 border-transparent p-0.5 hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (!open && event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            requestAnimationFrame(() => focusItem(0));
          }
        }}
      >
        <Avatar id={avatarId} name={name} size={40} />
      </button>
      {open && (
        <div
          role="menu"
          aria-labelledby={id}
          className="absolute right-0 z-50 mt-3 w-64 max-w-[calc(100vw-2rem)] rounded-3xl bg-card p-3 shadow-xl"
        >
          <p className="break-words px-3 pt-2 font-semibold">{name}</p>
          <p className="px-3 pb-3 text-sm text-muted-foreground">{roleName}</p>
          {[
            [cabinet, t("Мой кабинет")],
            [lp("/account"), t("Профиль и настройки")],
          ].map(([href, label]) => (
            <Link
              key={label}
              role="menuitem"
              tabIndex={0}
              className="block rounded-full px-3 py-2 text-sm font-semibold hover:bg-muted focus:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              href={href!}
              onClick={() => setOpen(false)}
            >
              {label}
            </Link>
          ))}
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={logout}
            className="mt-2 block w-full rounded-full bg-muted px-3 py-2 text-left text-sm font-bold hover:bg-border focus:bg-border focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          >
            {busy ? t("Выходим…") : t("Выйти")}
          </button>
          {error && (
            <p role="alert" className="p-3 text-sm text-peach-ink">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

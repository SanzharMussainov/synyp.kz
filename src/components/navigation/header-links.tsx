"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { splitLocale } from "@/i18n/paths";
import { headerSection } from "./links";

/**
 * «Войти» и «Регистрация» гостя: выделена открытая страница, а на остальных
 * страницах — регистрация, как главное действие.
 */
export function AuthLinks({
  login,
  register,
}: {
  login: string[];
  register: string[];
}) {
  const section = headerSection(splitLocale(usePathname()).path);
  const look = (selected: boolean) =>
    selected
      ? "bg-primary text-primary-foreground hover:bg-primary-hover"
      : "bg-muted text-foreground hover:bg-border";
  return (
    <div className="flex gap-1 rounded-full bg-card p-1 text-xs font-bold shadow-soft sm:p-1.5 sm:text-sm">
      <Link
        aria-current={section === "/login" ? "page" : undefined}
        className={`rounded-full px-3 py-2 sm:px-4 ${look(section === "/login")}`}
        href={login[0]!}
      >
        {login[1]}
      </Link>
      <Link
        aria-current={section === "/register" ? "page" : undefined}
        className={`hidden rounded-full px-3 py-2 min-[420px]:block sm:px-4 ${look(section !== "/login")}`}
        href={register[0]!}
      >
        {register[1]}
      </Link>
    </div>
  );
}

/**
 * Ссылки шапки: открытый раздел — в цветной «таблетке» с aria-current. Клиентский
 * компонент, потому что шапка при переходах внутри сайта не перерисовывается.
 * links — готовые адреса и подписи на языке страницы (их переводит SiteHeader).
 */
export function HeaderLinks({
  links,
  className,
  idle,
  onNavigate,
}: {
  links: string[][];
  className: string;
  /** Вид ссылки, раздел которой сейчас не открыт. */
  idle: string;
  onNavigate?: () => void;
}) {
  const path = splitLocale(usePathname()).path;
  return links.map(([href, label]) => {
    const target = splitLocale(href!).path;
    const active = headerSection(path) === target;
    return (
      <Link
        key={label}
        href={href!}
        onClick={onNavigate}
        aria-current={active ? (path === target ? "page" : "true") : undefined}
        className={`${className} ${active ? "bg-primary text-primary-foreground hover:bg-primary-hover" : idle}`}
      >
        {label}
      </Link>
    );
  });
}

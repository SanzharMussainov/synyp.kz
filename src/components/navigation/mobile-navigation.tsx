"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { Menu } from "lucide-react";
import { useI18n } from "@/i18n/client";
/** links — готовые адреса и подписи на языке страницы (их переводит SiteHeader). */
export function MobileNavigation({
  links,
  anonymous,
}: {
  links: string[][];
  anonymous: boolean;
}) {
  const { t, lp } = useI18n();
  const root = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function outside(event: PointerEvent) {
      if (root.current && !root.current.contains(event.target as Node))
        root.current.open = false;
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && root.current?.open) {
        root.current.open = false;
        root.current.querySelector("summary")?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  return (
    <details className="md:hidden" ref={root}>
      <summary
        aria-label={t("Открыть главное меню")}
        className="list-none cursor-pointer rounded-full bg-card p-2.5 shadow-soft focus-visible:outline-primary [&::-webkit-details-marker]:hidden"
      >
        <Menu size={22} aria-hidden />
      </summary>
      <nav
        aria-label={t("Мобильное меню")}
        className="absolute inset-x-4 top-full z-40 mt-2 flex flex-col gap-1 rounded-3xl bg-card p-3 shadow-lg"
      >
        {[
          ...links,
          ...(anonymous
            ? [
                [lp("/login"), t("Войти")],
                [lp("/register"), t("Регистрация")],
              ]
            : []),
        ].map(([href, label]) => (
          <Link
            className="rounded-full px-4 py-3 text-sm font-bold text-foreground hover:bg-muted"
            key={label}
            href={href!}
            onClick={() => {
              if (root.current) root.current.open = false;
            }}
          >
            {label}
          </Link>
        ))}
      </nav>
    </details>
  );
}

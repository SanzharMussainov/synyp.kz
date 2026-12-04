"use client";
import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useI18n } from "@/i18n/client";
import { switchLocale } from "@/i18n/paths";

/**
 * «Қаз» / «Рус»: та же страница на другом языке (src/i18n/paths.ts).
 *
 * Обычная ссылка, а не <Link>: адреса /x и /kk/x — один маршрут, и при переходе внутри
 * приложения Next не перерисовывает корневой layout (шапку, <html lang>, язык
 * клиентских компонентов). Язык меняется только полной загрузкой страницы. Адрес
 * берётся из браузера: шапка при переходах по сайту не перерисовывается.
 */
export function LanguageSwitch() {
  return (
    <Suspense fallback={<SwitchLink search="" />}>
      <WithSearch />
    </Suspense>
  );
}

function WithSearch() {
  const search = useSearchParams().toString();
  return <SwitchLink search={search ? `?${search}` : ""} />;
}

function SwitchLink({ search }: { search: string }) {
  const { locale } = useI18n();
  const pathname = usePathname();
  const to = locale === "kk" ? "ru" : "kk";
  return (
    <a
      href={switchLocale(pathname + search, to)}
      hrefLang={to}
      lang={to}
      // Подпись — на языке, на который переключаем, и начинается с видимого «Қаз» /
      // «Рус»: голосом нажимают то, что видят (WCAG 2.5.3). i18n-ignore
      aria-label={
        to === "kk"
          ? "Қаз — қазақ тіліне ауысу" // i18n-ignore
          : "Рус — переключить на русский язык" // i18n-ignore
      }
      className="rounded-full bg-card px-3 py-2 text-xs font-bold shadow-soft hover:bg-muted sm:text-sm"
    >
      {to === "kk" ? "Қаз" : "Рус" /* i18n-ignore */}
    </a>
  );
}

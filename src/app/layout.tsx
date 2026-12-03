import { SiteHeader } from "@/components/navigation/site-header";
import type { Metadata } from "next";
import { appConfig } from "@/lib/config";
import { siteOrigin } from "@/modules/catalog/seo";
import { getI18n } from "@/i18n/server";
import { I18nProvider } from "@/i18n/client";
import { kkClient } from "@/i18n/kk/client";
import { preload } from "react-dom";
import "./globals.css";

// Read at request time: the site address comes from the runtime environment.
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    metadataBase: new URL(siteOrigin()),
    title: {
      default: appConfig.brandName,
      template: `%s · ${appConfig.brandName}`,
    },
    description: t("Групповые занятия с преподавателями в Казахстане."),
    robots: { index: false, follow: false },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const { locale, t } = await getI18n();
  // Шрифт первого экрана грузится сразу, а не после разбора CSS: меньше LCP и сдвиг
  // текста при подмене шрифта. Казахские буквы (Қ, Ә, Ө…) — в cyrillic-ext.
  for (const subset of [
    "cyrillic",
    "latin",
    ...(locale === "kk" ? ["cyrillic-ext"] : []),
  ])
    preload(`/fonts/nunito/nunito-${subset}-wght-normal.woff2`, {
      as: "font",
      type: "font/woff2",
      crossOrigin: "anonymous",
    });
  return (
    <html lang={locale}>
      <body>
        <I18nProvider
          locale={locale}
          dictionary={locale === "kk" ? kkClient : undefined}
        >
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-white focus:p-4"
          >
            {t("Перейти к содержимому")}
          </a>
          <SiteHeader />
          {children}
        </I18nProvider>
      </body>
    </html>
  );
}

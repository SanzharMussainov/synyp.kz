import { SiteHeader } from "@/components/navigation/site-header";
import type { Metadata } from "next";
import { appConfig } from "@/lib/config";
import { ru } from "@/i18n/ru";
import { siteOrigin } from "@/modules/catalog/seo";
import "./globals.css";

// Read at request time: the site address comes from the runtime environment.
export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(siteOrigin()),
    title: {
      default: appConfig.brandName,
      template: `%s · ${appConfig.brandName}`,
    },
    description: ru.description,
    robots: { index: false, follow: false },
  };
}

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang={appConfig.locale}>
      <body>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-white focus:p-4"
        >
          {ru.skip}
        </a>
        <SiteHeader />
        {children}
      </body>
    </html>
  );
}

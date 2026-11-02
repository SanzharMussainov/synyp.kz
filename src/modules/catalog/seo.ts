import type { Metadata } from "next";
import { appConfig } from "@/lib/config";
import { demoAllowed } from "./service";
export function siteOrigin() {
  return new URL(
    process.env.SITE_URL || process.env.APP_ORIGIN || "http://127.0.0.1:3000",
  ).origin;
}
export function publicMetadata(
  title: string,
  description: string,
  path: string,
  index = true,
): Metadata {
  const url = new URL(path, siteOrigin()).href;
  return {
    title: { absolute: `${title} · ${appConfig.brandName}` },
    description,
    alternates: { canonical: url },
    robots: { index: index && !demoAllowed(), follow: true },
    openGraph: {
      type: "website",
      locale: "ru_KZ",
      siteName: appConfig.brandName,
      title: `${title} · ${appConfig.brandName}`,
      description,
      url,
    },
    twitter: { card: "summary", title, description },
  };
}

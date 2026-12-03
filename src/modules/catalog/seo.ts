import type { Metadata } from "next";
import { appConfig } from "@/lib/config";
import { getLocale } from "@/i18n/server";
import { withLocale } from "@/i18n/paths";
import { demoAllowed } from "./service";
export function siteOrigin() {
  return new URL(
    process.env.SITE_URL || process.env.APP_ORIGIN || "http://127.0.0.1:3000",
  ).origin;
}
/**
 * Metadata of a public page. The preview picture is given explicitly: a page-level
 * openGraph object replaces the file-based picture of its segment, so a group page
 * passes its own /groups/<slug>/opengraph-image and every other page the site-wide one.
 * metadataBase makes the picture URL absolute with the real site address (otherwise
 * Next.js writes localhost and WhatsApp shows no preview).
 *
 * Languages: the canonical address is the one of the current language (/kk/... for
 * Kazakh); hreflang links point to both versions, x-default to Russian. Title and
 * description come already translated from the page.
 */
export async function publicMetadata(
  title: string,
  description: string,
  path: string,
  index = true,
  image = "/opengraph-image",
): Promise<Metadata> {
  const locale = await getLocale();
  const absolute = (p: string) => new URL(p, siteOrigin()).href;
  const url = absolute(withLocale(path, locale));
  const images = [
    {
      url: withLocale(image, locale),
      width: 1200,
      height: 630,
      alt: title,
      type: "image/png",
    },
  ];
  return {
    metadataBase: new URL(siteOrigin()),
    title: { absolute: `${title} · ${appConfig.brandName}` },
    description,
    alternates: {
      canonical: url,
      languages: {
        ru: absolute(path),
        kk: absolute(withLocale(path, "kk")),
        "x-default": absolute(path),
      },
    },
    robots: { index: index && !demoAllowed(), follow: true },
    openGraph: {
      type: "website",
      locale: locale === "kk" ? "kk_KZ" : "ru_KZ",
      alternateLocale: locale === "kk" ? ["ru_KZ"] : ["kk_KZ"],
      siteName: appConfig.brandName,
      title: `${title} · ${appConfig.brandName}`,
      description,
      url,
      images,
    },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

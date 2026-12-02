import type { Metadata } from "next";
import { appConfig } from "@/lib/config";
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
 */
export function publicMetadata(
  title: string,
  description: string,
  path: string,
  index = true,
  image = "/opengraph-image",
): Metadata {
  const url = new URL(path, siteOrigin()).href;
  const images = [
    { url: image, width: 1200, height: 630, alt: title, type: "image/png" },
  ];
  return {
    metadataBase: new URL(siteOrigin()),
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
      images,
    },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

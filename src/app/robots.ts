import type { MetadataRoute } from "next";
import { demoAllowed } from "@/modules/catalog/service";
import { siteOrigin } from "@/modules/catalog/seo";
import { KK_PREFIX } from "@/i18n/paths";
// Закрытые разделы — и в казахской версии (/kk/...).
const closed = [
  "/account",
  "/admin",
  "/teacher/",
  "/teacher$",
  "/parent",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/resend-verification",
];
export const dynamic = "force-dynamic";
export default function robots(): MetadataRoute.Robots {
  if (demoAllowed()) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", ...closed, ...closed.map((p) => KK_PREFIX + p)],
    },
    sitemap: new URL("/sitemap.xml", siteOrigin()).href,
  };
}

import type { MetadataRoute } from "next";
import { demoAllowed } from "@/modules/catalog/service";
import { siteOrigin } from "@/modules/catalog/seo";
export const dynamic = "force-dynamic";
export default function robots(): MetadataRoute.Robots {
  if (demoAllowed()) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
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
      ],
    },
    sitemap: new URL("/sitemap.xml", siteOrigin()).href,
  };
}

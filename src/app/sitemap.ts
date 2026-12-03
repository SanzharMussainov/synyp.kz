import type { MetadataRoute } from "next";
import {
  demoAllowed,
  indexableGroups,
  indexableTaxonomies,
  seoPagePath,
  seoPages,
} from "@/modules/catalog/service";
import { siteOrigin } from "@/modules/catalog/seo";
import { withLocale } from "@/i18n/paths";
export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (demoAllowed()) return [];
  const groups = await indexableGroups();
  // Подборки — от MIN_INDEX_GROUPS настоящих групп (решение владельца от 3 декабря).
  const taxonomy = await indexableTaxonomies();
  const pages = await seoPages(true);
  const paths = [
    "/",
    "/for-teachers",
    "/help",
    ...(groups.length ? ["/groups"] : []),
    ...groups.map((g) => `/groups/${g.slug}`),
    ...[...new Set(groups.map((g) => g.teacherSlug))].map(
      (s) => `/teachers/${s}`,
    ),
    ...taxonomy.map(
      (s) => `/${s.kind === "subject" ? "subjects" : "cities"}/${s.slug}`,
    ),
    // «Предмет в городе», «предмет онлайн», подготовка к экзамену — общая, в городе и
    // онлайн.
    ...pages.map(seoPagePath),
  ];
  const changed = new Map(
    groups.map((g) => [`/groups/${g.slug}`, new Date(g.updatedAt)]),
  );
  // Каждая страница — на русском и казахском (/kk/...), с взаимными hreflang.
  const absolute = (p: string) => new URL(p, siteOrigin()).href;
  return [...new Set(paths)].slice(0, 25000).flatMap((path) =>
    (["ru", "kk"] as const).map((locale) => ({
      url: absolute(withLocale(path, locale)),
      alternates: {
        languages: {
          ru: absolute(path),
          kk: absolute(withLocale(path, "kk")),
        },
      },
      ...(changed.has(path) ? { lastModified: changed.get(path) } : {}),
    })),
  );
}

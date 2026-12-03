import type { MetadataRoute } from "next";
import {
  demoAllowed,
  indexableCombos,
  indexableGroups,
  indexableTaxonomies,
} from "@/modules/catalog/service";
import { siteOrigin } from "@/modules/catalog/seo";
export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (demoAllowed()) return [];
  const groups = await indexableGroups();
  // Подборки (предмет, город, «предмет в городе») — от MIN_INDEX_GROUPS групп.
  const taxonomy = await indexableTaxonomies();
  const combos = await indexableCombos();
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
    // «Предмет в городе»: очные группы направления в городе.
    ...combos.map((c) => `/subjects/${c.subject}/${c.city}`),
  ];
  const changed = new Map(
    groups.map((g) => [`/groups/${g.slug}`, new Date(g.updatedAt)]),
  );
  return [...new Set(paths)].slice(0, 50000).map((path) => ({
    url: new URL(path, siteOrigin()).href,
    ...(changed.has(path) ? { lastModified: changed.get(path) } : {}),
  }));
}

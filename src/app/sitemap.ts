import type { MetadataRoute } from "next";
import {
  demoAllowed,
  indexableGroups,
  seoTaxonomies,
} from "@/modules/catalog/service";
import { siteOrigin } from "@/modules/catalog/seo";
export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (demoAllowed()) return [];
  const groups = await indexableGroups();
  const taxonomy = await seoTaxonomies(true);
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
  ];
  const changed = new Map(
    groups.map((g) => [`/groups/${g.slug}`, new Date(g.updatedAt)]),
  );
  return [...new Set(paths)].slice(0, 50000).map((path) => ({
    url: new URL(path, siteOrigin()).href,
    ...(changed.has(path) ? { lastModified: changed.get(path) } : {}),
  }));
}

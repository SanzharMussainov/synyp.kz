import { notFound } from "next/navigation";
import { Marketplace, Breadcrumbs, GroupGrid, Pagination } from "./marketplace";
import { landing } from "@/modules/catalog/service";
import { parseFilters, type SearchParams } from "@/modules/catalog/filters";
import { publicMetadata } from "@/modules/catalog/seo";
export type LandingProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SearchParams>;
};
async function load(kind: "subject" | "city", props: LandingProps) {
  const query = await props.searchParams;
  const f = parseFilters(query);
  if (f.invalid || Object.keys(query).some((k) => k !== "page")) notFound();
  const item = await landing(kind, (await props.params).slug, f.page);
  if (!item || (f.page > 1 && f.page > item.pages)) notFound();
  return item;
}
function title(kind: "subject" | "city", name: string) {
  return kind === "subject"
    ? `${name}: групповые занятия`
    : `Групповые занятия — ${name}`;
}
export async function landingMetadata(
  kind: "subject" | "city",
  props: LandingProps,
) {
  const item = await load(kind, props);
  const suffix = item.page > 1 ? ` — страница ${item.page}` : "";
  return publicMetadata(
    title(kind, item.name) + suffix,
    item.description.slice(0, 140) + suffix,
    `/${kind === "subject" ? "subjects" : "cities"}/${item.slug}${item.page > 1 ? `?page=${item.page}` : ""}`,
  );
}
export async function Landing({
  kind,
  props,
}: {
  kind: "subject" | "city";
  props: LandingProps;
}) {
  const item = await load(kind, props);
  const path = `/${kind === "subject" ? "subjects" : "cities"}/${item.slug}`;
  return (
    <Marketplace>
      <Breadcrumbs
        items={[{ label: "Каталог", href: "/groups" }, { label: item.name }]}
      />
      <h1 className="text-4xl font-black tracking-tight sm:text-5xl">
        {title(kind, item.name)}
      </h1>
      <p className="mt-5 mb-8 max-w-3xl whitespace-pre-line leading-relaxed text-muted-foreground">
        {item.description}
      </p>
      <GroupGrid groups={item.groups} />
      <Pagination
        page={item.page}
        pages={item.pages}
        href={(page) => path + (page > 1 ? `?page=${page}` : "")}
      />
    </Marketplace>
  );
}

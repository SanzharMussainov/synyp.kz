import { notFound } from "next/navigation";
import {
  Marketplace,
  Breadcrumbs,
  GroupGrid,
  Pagination,
} from "@/components/catalog/marketplace";
import { Filters } from "@/components/catalog/filters";
import { QuickFilters } from "@/components/catalog/quick-filters";
import { catalog, facets } from "@/modules/catalog/service";
import {
  parseFilters,
  filterUrl,
  hasFilters,
  type SearchParams,
} from "@/modules/catalog/filters";
import { publicMetadata } from "@/modules/catalog/seo";
export const dynamic = "force-dynamic";
type Props = { searchParams: Promise<SearchParams> };
export async function generateMetadata({ searchParams }: Props) {
  const f = parseFilters(await searchParams);
  const result = await catalog(f);
  if (f.page > 1 && f.page > result.pages) notFound();
  return publicMetadata(
    `Каталог групповых занятий${f.page > 1 ? ` — страница ${f.page}` : ""}`,
    `Групповые занятия онлайн и офлайн. Предметы, уровни, языки, расписание и стоимость.${f.page > 1 ? ` Страница ${f.page}.` : ""}`,
    `/groups${filterUrl(f)}`,
    !hasFilters(f) && result.total > 0,
  );
}
export default async function Groups({ searchParams }: Props) {
  const f = parseFilters(await searchParams);
  const [result, options] = await Promise.all([catalog(f), facets()]);
  if (f.page > 1 && f.page > result.pages) notFound();
  return (
    <Marketplace>
      <Breadcrumbs items={[{ label: "Каталог занятий" }]} />
      <h1 className="text-4xl font-black tracking-tight sm:text-5xl">
        Найдите свои занятия
      </h1>
      <p className="mt-3 mb-8 text-muted-foreground">
        Для школы, работы и собственных интересов. Онлайн или рядом с вами.
      </p>
      <QuickFilters filters={f} />
      <Filters filters={f} options={options} />
      {f.invalid && (
        <p role="alert" className="mb-5 rounded-2xl bg-sun p-4 text-sun-ink">
          Некорректные параметры поиска. Проверьте фильтры или сбросьте их.
        </p>
      )}
      <h2 className="mb-5 text-sm font-bold text-muted-foreground">
        Найдено групп: {result.total}
      </h2>
      <GroupGrid groups={result.groups} />
      <Pagination
        page={f.page}
        pages={result.pages}
        href={(page) => `/groups${filterUrl(f, page)}`}
      />
    </Marketplace>
  );
}

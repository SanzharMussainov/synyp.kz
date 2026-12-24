import { notFound } from "next/navigation";
import {
  Marketplace,
  Breadcrumbs,
  GroupGrid,
  Pagination,
} from "@/components/catalog/marketplace";
import { Filters } from "@/components/catalog/filters";
import { QuickFilters } from "@/components/catalog/quick-filters";
import { SoftLight } from "@/components/brand/soft-light";
import { Words } from "@/components/ui/words";
import { catalog, facets, seoPages } from "@/modules/catalog/service";
import { SeoLinks } from "@/components/catalog/landing";
import {
  parseFilters,
  filterUrl,
  hasFilters,
  type SearchParams,
} from "@/modules/catalog/filters";
import { publicMetadata } from "@/modules/catalog/seo";
import { getI18n } from "@/i18n/server";
export const dynamic = "force-dynamic";
type Props = { searchParams: Promise<SearchParams> };
export async function generateMetadata({ searchParams }: Props) {
  const f = parseFilters(await searchParams);
  const result = await catalog(f);
  if (f.page > 1 && f.page > result.pages) notFound();
  const { t } = await getI18n();
  return publicMetadata(
    f.page > 1
      ? t("Каталог групповых занятий — страница {n}", { n: f.page })
      : t("Каталог групповых занятий"),
    `${t("Групповые занятия онлайн и офлайн. Предметы, уровни, языки, расписание и стоимость.")}${f.page > 1 ? ` ${t("Страница {n}.", { n: f.page })}` : ""}`,
    `/groups${filterUrl(f)}`,
    !hasFilters(f) && result.total > 0,
  );
}
export default async function Groups({ searchParams }: Props) {
  const f = parseFilters(await searchParams);
  const [result, options, pages, { t }] = await Promise.all([
    catalog(f),
    facets(),
    seoPages(),
    getI18n(),
  ]);
  if (f.page > 1 && f.page > result.pages) notFound();
  return (
    <Marketplace>
      <Breadcrumbs items={[{ label: t("Каталог занятий") }]} />
      <div className="relative pt-2 pb-8">
        <SoftLight tones={["peach", "lilac"]} className="opacity-80" />
        <h1 className="display text-[clamp(2.4rem,5.4vw,4rem)]">
          <Words parts={[t("Найдите свои занятия")]} />
        </h1>
        <p className="lead motion-rise motion-step-2 mt-4">
          {t(
            "Для школы, работы и собственных интересов. Онлайн или рядом с вами.",
          )}
        </p>
      </div>
      <QuickFilters filters={f} />
      <Filters filters={f} options={options} />
      {f.invalid && (
        <p role="alert" className="mb-5 rounded-2xl bg-sun p-4 text-sun-ink">
          {t(
            "Некорректные параметры поиска. Проверьте фильтры или сбросьте их.",
          )}
        </p>
      )}
      <h2 className="mb-5 text-sm font-bold text-muted-foreground">
        {t("Найдено групп: {n}", { n: result.total })}
      </h2>
      <GroupGrid
        groups={result.groups}
        empty={hasFilters(f) ? "filters" : "catalog"}
      />
      <Pagination
        page={f.page}
        pages={result.pages}
        href={(page) => `/groups${filterUrl(f, page)}`}
      />
      {/* Перелинковка: подборки от трёх групп — на первой странице без фильтров. */}
      {!hasFilters(f) && f.page === 1 && (
        <SeoLinks pages={pages.slice(0, 24)} title={t("Популярные подборки")} />
      )}
    </Marketplace>
  );
}

import { TeacherBadge } from "@/components/reviews/badge";
import { PublicReviews } from "@/components/reviews/public";
import { cache } from "react";
import { notFound } from "next/navigation";
import {
  Marketplace,
  Breadcrumbs,
  GroupGrid,
  Pagination,
} from "@/components/catalog/marketplace";
import { catalog, publicTeacher } from "@/modules/catalog/service";
import {
  parseFilters,
  withoutTracking,
  type SearchParams,
} from "@/modules/catalog/filters";
import { publicMetadata } from "@/modules/catalog/seo";
import { getI18n } from "@/i18n/server";
export const dynamic = "force-dynamic";
type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SearchParams>;
};
const load = cache(publicTeacher);
export async function generateMetadata({ params, searchParams }: Props) {
  const p = await load((await params).slug);
  if (!p) notFound();
  const query = withoutTracking(await searchParams);
  const f = parseFilters(query);
  const { t } = await getI18n();
  return publicMetadata(
    f.page > 1
      ? t("{name} — преподаватель, страница {n}", { name: p.name, n: f.page })
      : t("{name} — преподаватель", { name: p.name }),
    `${p.biography.slice(0, 140)}${f.page > 1 ? ` ${t("Страница {n}.", { n: f.page })}` : ""}`,
    `/teachers/${p.slug}${f.page > 1 ? `?page=${f.page}` : ""}`,
    !p.isDemo && !f.invalid && !query.reviewsPage,
  );
}
export default async function Teacher({ params, searchParams }: Props) {
  const p = await load((await params).slug);
  if (!p) notFound();
  const query = withoutTracking(await searchParams);
  const f = parseFilters(query);
  const reviewsPage = Number(query.reviewsPage || 1);
  if (
    !Number.isInteger(reviewsPage) ||
    reviewsPage < 1 ||
    reviewsPage > 10000 ||
    f.invalid ||
    Object.keys(query).some((k) => !["page", "reviewsPage"].includes(k))
  )
    notFound();
  const [result, { t }] = await Promise.all([
    catalog(f, { teacher: p.slug }),
    getI18n(),
  ]);
  if (f.page > 1 && f.page > result.pages) notFound();
  return (
    <Marketplace>
      <Breadcrumbs
        items={[{ label: t("Каталог"), href: "/groups" }, { label: p.name }]}
      />
      <section className="mb-10 rounded-[2.5rem] bg-warm p-7 sm:p-10">
        <p className="inline-block rounded-full bg-card px-4 py-1.5 text-sm font-bold text-lilac-ink">
          {t("Преподаватель")}
          {p.isDemo ? ` · ${t("Демо — синтетический профиль")}` : ""}
        </p>
        <h1 className="mt-3 text-3xl font-black sm:text-5xl">{p.name}</h1>
        {result.groups[0] && <TeacherBadge group={result.groups[0]} />}
        <PublicReviews slug={p.slug} page={reviewsPage} />
        <p className="mt-5 max-w-3xl whitespace-pre-line leading-relaxed break-words">
          {p.biography}
        </p>
        <p className="mt-6 text-sm text-muted-foreground">
          {t(
            "Контакты преподавателя доступны в личном кабинете после одобрения заявки, только во время участия.",
          )}
        </p>
      </section>
      <h2 className="mb-6 text-3xl font-black">{t("Группы преподавателя")}</h2>
      <GroupGrid groups={result.groups} empty="teacher" />
      <Pagination
        page={f.page}
        pages={result.pages}
        href={(page) => `/teachers/${p.slug}${page > 1 ? `?page=${page}` : ""}`}
      />
    </Marketplace>
  );
}

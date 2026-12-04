import Link from "next/link";
import { notFound } from "next/navigation";
import { Marketplace, Breadcrumbs, GroupGrid, Pagination } from "./marketplace";
import { JsonLd } from "@/components/seo/json-ld";
import {
  comboLanding,
  landing,
  landingFacts,
  MIN_INDEX_GROUPS,
  seoTaxonomies,
  type LandingFacts,
} from "@/modules/catalog/service";
import {
  parseFilters,
  withoutTracking,
  type SearchParams,
} from "@/modules/catalog/filters";
import { publicMetadata } from "@/modules/catalog/seo";
import { getI18n } from "@/i18n/server";
import type { I18n } from "@/i18n/core";
import {
  ENROLL_QUESTIONS,
  landingFaq,
  landingIntro,
  landingTitle,
  snippet,
  type LandingNames,
} from "@/modules/catalog/landing-text";
// Тексты страниц — на языке запроса (src/modules/catalog/landing-text.ts); названия из
// базы переводит словарь, описание раздела пишет администратор по-русски, поэтому в
// казахской версии его заменяет казахское вступление.
export type LandingProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SearchParams>;
};
export type ComboProps = {
  params: Promise<{ slug: string; city: string }>;
  searchParams: Promise<SearchParams>;
};
const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;
async function page(props: { searchParams: Promise<SearchParams> }) {
  const query = withoutTracking(await props.searchParams);
  const f = parseFilters(query);
  if (f.invalid || Object.keys(query).some((k) => k !== "page")) notFound();
  return f.page;
}
async function load(kind: "subject" | "city", props: LandingProps) {
  const p = await page(props);
  const item = await landing(kind, (await props.params).slug, p);
  if (!item || (p > 1 && p > item.pages)) notFound();
  const facts = await landingFacts({ [kind]: item.slug });
  const names: LandingNames = { [kind]: item.name };
  return { item, facts, names };
}
async function loadCombo(props: ComboProps) {
  const { slug, city } = await props.params;
  if (!slugPattern.test(slug) || !slugPattern.test(city)) notFound();
  const p = await page(props);
  const item = await comboLanding(slug, city, p);
  if (!item || (p > 1 && p > item.pages)) notFound();
  const facts = await landingFacts({ subject: slug, city });
  const names: LandingNames = {
    subject: item.subject.name,
    city: item.city.name,
  };
  return { item, facts, names };
}
async function metadata(
  names: LandingNames,
  facts: LandingFacts,
  path: string,
  item: { page: number; total: number },
) {
  const i18n = await getI18n();
  const current = item.page;
  const suffix = current > 1 ? i18n.t(" — страница {n}", { n: current }) : "";
  return publicMetadata(
    landingTitle(names, facts, i18n) + suffix,
    snippet(landingIntro(names, facts, i18n)) + suffix,
    path + (current > 1 ? `?page=${current}` : ""),
    // Подборка из одной-двух групп повторяет их страницы: в поиск — от трёх.
    item.total >= MIN_INDEX_GROUPS,
  );
}
export async function landingMetadata(
  kind: "subject" | "city",
  props: LandingProps,
) {
  const { item, facts, names } = await load(kind, props);
  return metadata(
    names,
    facts,
    `/${kind === "subject" ? "subjects" : "cities"}/${item.slug}`,
    item,
  );
}
export async function comboMetadata(props: ComboProps) {
  const { item, facts, names } = await loadCombo(props);
  return metadata(
    names,
    facts,
    `/subjects/${item.subject.slug}/${item.city.slug}`,
    item,
  );
}

/** Коротко о разделе, ссылки на соседние страницы и вопросы-ответы. */
function Facts({
  names,
  facts,
  related,
  i18n,
}: {
  names: LandingNames;
  facts: LandingFacts;
  related?: { href: (slug: string) => string; title: string };
  i18n: I18n;
}) {
  const { t, lp } = i18n;
  return (
    <section
      aria-label={t("Коротко")}
      className="mb-8 rounded-[2rem] bg-card p-6 shadow-soft"
    >
      <p className="max-w-3xl leading-relaxed">
        {landingIntro(names, facts, i18n)}
      </p>
      {related && !!facts.related.length && (
        <nav aria-label={related.title} className="mt-4">
          <h2 className="text-sm font-bold text-muted-foreground">
            {related.title}
          </h2>
          <ul className="mt-2 flex flex-wrap gap-2">
            {facts.related.map((r) => (
              <li key={r.slug}>
                <Link
                  href={lp(related.href(r.slug))}
                  className="inline-block rounded-full bg-muted px-4 py-2 text-sm font-bold hover:bg-warm"
                >
                  {t(r.name)} · {r.total}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </section>
  );
}
function Faq({
  names,
  facts,
  i18n,
  page,
}: {
  names: LandingNames;
  facts: LandingFacts;
  i18n: I18n;
  page: number;
}) {
  const faq = landingFaq(names, facts, i18n);
  // Разметка FAQPage — один раз: только на первой странице и без вопроса, общего для
  // всех страниц (правило Google для повторяющихся вопросов).
  const marked =
    page === 1 ? faq.filter((q) => !ENROLL_QUESTIONS.has(q.question)) : [];
  return (
    <section aria-labelledby="faq" className="mt-12 max-w-3xl">
      <h2 id="faq" className="text-2xl font-black">
        {i18n.t("Вопросы и ответы")}
      </h2>
      <dl className="mt-5 space-y-4">
        {faq.map((q) => (
          <div key={q.question} className="rounded-2xl bg-card p-5 shadow-soft">
            <dt className="font-bold">{q.question}</dt>
            <dd className="mt-2 leading-relaxed text-muted-foreground">
              {q.answer}
            </dd>
          </div>
        ))}
      </dl>
      {marked.length > 0 && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: marked.map((q) => ({
              "@type": "Question",
              name: q.question,
              acceptedAnswer: { "@type": "Answer", text: q.answer },
            })),
          }}
        />
      )}
    </section>
  );
}
export async function Landing({
  kind,
  props,
}: {
  kind: "subject" | "city";
  props: LandingProps;
}) {
  const { item, facts, names } = await load(kind, props);
  const i18n = await getI18n();
  const { t, lp, locale } = i18n;
  const path = `/${kind === "subject" ? "subjects" : "cities"}/${item.slug}`;
  return (
    <Marketplace>
      <Breadcrumbs
        items={[
          { label: t("Каталог"), href: lp("/groups") },
          { label: t(item.name) },
        ]}
      />
      <h1
        className={`${locale === "ru" ? "" : "mb-6 "}text-4xl font-black tracking-tight sm:text-5xl`}
      >
        {landingTitle(names, facts, i18n)}
      </h1>
      {locale === "ru" && (
        <p className="mt-5 mb-6 max-w-3xl whitespace-pre-line leading-relaxed text-muted-foreground">
          {item.description}
        </p>
      )}
      <Facts
        names={names}
        facts={facts}
        i18n={i18n}
        related={
          kind === "subject"
            ? {
                title: t("Очно по городам"),
                href: (city) => `/subjects/${item.slug}/${city}`,
              }
            : {
                title: t("По направлениям"),
                href: (subject) => `/subjects/${subject}/${item.slug}`,
              }
        }
      />
      <GroupGrid groups={item.groups} />
      <Pagination
        page={item.page}
        pages={item.pages}
        href={(page) => lp(path + (page > 1 ? `?page=${page}` : ""))}
      />
      <Faq names={names} facts={facts} i18n={i18n} page={item.page} />
    </Marketplace>
  );
}
/** «Предмет в городе», например /subjects/english/almaty. */
export async function ComboLanding({ props }: { props: ComboProps }) {
  const { item, facts, names } = await loadCombo(props);
  const i18n = await getI18n();
  const { t, lp } = i18n;
  const path = `/subjects/${item.subject.slug}/${item.city.slug}`;
  // Страница предмета есть только у предметов с собственным описанием.
  const subjectPage = (await seoTaxonomies()).some(
    (t) => t.kind === "subject" && t.slug === item.subject.slug,
  );
  return (
    <Marketplace>
      <Breadcrumbs
        items={[
          { label: t("Каталог"), href: lp("/groups") },
          {
            label: t(item.subject.name),
            href: lp(
              subjectPage
                ? `/subjects/${item.subject.slug}`
                : `/groups?subject=${item.subject.slug}`,
            ),
          },
          { label: t(item.city.name) },
        ]}
      />
      <h1 className="mb-6 text-4xl font-black tracking-tight sm:text-5xl">
        {landingTitle(names, facts, i18n)}
      </h1>
      <Facts names={names} facts={facts} i18n={i18n} />
      <GroupGrid groups={item.groups} />
      <Pagination
        page={item.page}
        pages={item.pages}
        href={(page) => lp(path + (page > 1 ? `?page=${page}` : ""))}
      />
      <Faq names={names} facts={facts} i18n={i18n} page={item.page} />
    </Marketplace>
  );
}

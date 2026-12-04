import Link from "next/link";
import { notFound } from "next/navigation";
import { Marketplace, Breadcrumbs, GroupGrid, Pagination } from "./marketplace";
import { JsonLd } from "@/components/seo/json-ld";
import {
  comboLanding,
  facetLanding,
  landing,
  landingFacts,
  MIN_INDEX_GROUPS,
  seoPagePath,
  seoTaxonomies,
  type LandingFacts,
  type LandingScope,
  type PublicGroup,
  type SeoPage,
} from "@/modules/catalog/service";
import {
  PAGE_SIZE,
  parseFilters,
  withoutTracking,
  type SearchParams,
} from "@/modules/catalog/filters";
import { publicMetadata, siteOrigin } from "@/modules/catalog/seo";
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
// Подборки для поиска (решения владельца от 3 и 4 декабря 2026 года). Адреса — латиница
// из адресов справочников, вложенность повторяет хлебные крошки:
//   /subjects/<предмет>, /cities/<город>, /subjects/<предмет>/<город>,
//   /subjects/<предмет>/online, /exams/<экзамен>, /exams/<экзамен>/<город>,
//   /exams/<экзамен>/online.
// Тексты — на языке запроса (src/modules/catalog/landing-text.ts); названия из базы
// переводит словарь, описание раздела пишет администратор по-русски, поэтому в казахской
// версии его заменяет казахское вступление. В поиск подборка идёт от MIN_INDEX_GROUPS
// групп, ниже — noindex.
export type LandingProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SearchParams>;
};
export type ComboProps = {
  params: Promise<{ slug: string; city: string }>;
  searchParams: Promise<SearchParams>;
};
/** Подборки без описания редактора: «предмет онлайн» и подготовка к экзамену. */
export type FacetKind = "subject-online" | "exam" | "exam-online" | "exam-city";
export type FacetProps = {
  params: Promise<{ slug: string; city?: string }>;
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
function facetScope(kind: FacetKind, slug: string, city = ""): LandingScope {
  switch (kind) {
    case "subject-online":
      return { subject: slug, online: true };
    case "exam":
      return { exam: slug };
    case "exam-online":
      return { exam: slug, online: true };
    case "exam-city":
      return { exam: slug, city };
  }
}
async function loadFacet(kind: FacetKind, props: FacetProps) {
  const { slug, city = "" } = await props.params;
  if (
    !slugPattern.test(slug) ||
    (kind === "exam-city" && !slugPattern.test(city))
  )
    notFound();
  const p = await page(props);
  const scope = facetScope(kind, slug, city);
  const item = await facetLanding(scope, p);
  if (!item || (p > 1 && p > item.pages)) notFound();
  const facts = await landingFacts(scope);
  const names: LandingNames = {
    subject: item.subject?.name,
    exam: item.exam?.name,
    city: item.city?.name,
    online: item.online,
  };
  const path = seoPagePath({ kind, slug, city: city || null });
  return { item, facts, names, path };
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
export async function facetMetadata(kind: FacetKind, props: FacetProps) {
  const { item, facts, names, path } = await loadFacet(kind, props);
  return metadata(names, facts, path, item);
}

/** Подпись ссылки на подборку — с главной, из каталога и со страниц подборок. */
export function seoPageLabel(
  p: Pick<SeoPage, "kind" | "name" | "cityName">,
  { t }: Pick<I18n, "t">,
) {
  const city = t(p.cityName ?? "");
  switch (p.kind) {
    case "subject-city":
      return t("{subject} в городе {city}", { subject: t(p.name), city });
    case "subject-online":
      return t("{subject} онлайн", { subject: t(p.name) });
    case "exam":
      return t("Подготовка к {exam}", { exam: t(p.name) });
    case "exam-online":
      return t("Подготовка к {exam} онлайн", { exam: t(p.name) });
    case "exam-city":
      return t("Подготовка к {exam} в городе {city}", {
        exam: t(p.name),
        city,
      });
  }
}
/** Ссылки на подборки: на главной и в каталоге. */
export async function SeoLinks({
  pages,
  title,
}: {
  pages: SeoPage[];
  title: string;
}) {
  const i18n = await getI18n();
  if (!pages.length) return null;
  return (
    <nav aria-label={title} className="mt-10">
      <h2 className="text-xl font-black">{title}</h2>
      <ul className="mt-4 flex flex-wrap gap-2.5">
        {pages.map((p) => (
          <li key={p.kind + p.slug + (p.city ?? "")}>
            <Link
              className="inline-block rounded-full bg-card px-4 py-2.5 text-sm font-bold shadow-sm hover:bg-muted"
              href={i18n.lp(seoPagePath(p))}
            >
              {seoPageLabel(p, i18n)} · {p.total}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Коротко о разделе, ссылки на соседние страницы и вопросы-ответы. */
function Facts({
  names,
  facts,
  related,
  online,
  i18n,
}: {
  names: LandingNames;
  facts: LandingFacts;
  related?: { href: (slug: string) => string; title: string };
  /** Подборка онлайн-групп этого предмета или экзамена. */
  online?: { href: string; label: string };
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
      {online && facts.online > 0 && (
        <p className="mt-4">
          <Link
            href={lp(online.href)}
            className="inline-block rounded-full bg-muted px-4 py-2 text-sm font-bold hover:bg-warm"
          >
            {online.label} · {facts.online}
          </Link>
        </p>
      )}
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
/**
 * Как выбрать группу и что спросить у преподавателя. Только то, что верно по
 * BUSINESS_RULES.md: оплата — напрямую преподавателю, контакты — после одобрения заявки,
 * отзывы — от родителей с одобренным участием и после модерации.
 */
function Guide({
  names,
  facts,
  i18n,
}: {
  names: LandingNames;
  facts: LandingFacts;
  i18n: I18n;
}) {
  const { t } = i18n;
  const choose = [
    t(
      "Сравните расписание, уровень, язык занятий и свободные места — они указаны в карточке каждой группы.",
    ),
    names.online
      ? t(
          "Время онлайн-группы указано по её часовому поясу: проверьте, что вам удобно.",
        )
      : names.city
        ? t(
            "Место занятий указано в карточке группы: проверьте, удобно ли добираться.",
          )
        : "",
    names.exam
      ? t(
          "Раздел экзамена, к которому готовит группа, указан в её карточке, если преподаватель его выбрал.",
        )
      : "",
    facts.trial
      ? t(
          "Группы с бесплатным первым занятием отмечены в карточке — с них удобно начать.",
        )
      : "",
    t(
      "Отзывы оставляют только родители, чьё участие одобрил преподаватель, и публикуются они после модерации.",
    ),
  ].filter(Boolean);
  const ask = [
    t("По какой программе идут занятия и какие материалы нужны."),
    t(
      "Сколько учеников сейчас в группе и как преподаватель следит за успехами каждого.",
    ),
    t("Что будет с пропущенным занятием."),
    names.exam ? t("Будут ли пробные тесты в формате экзамена.") : "",
    names.online
      ? t("На какой платформе проходят занятия и нужна ли камера.")
      : "",
    t(
      "Как и когда платить: оплата идёт напрямую преподавателю, условия вы согласуете с ним.",
    ),
  ].filter(Boolean);
  return (
    <section
      aria-labelledby="guide"
      className="mt-12 grid max-w-5xl gap-6 md:grid-cols-2"
    >
      <div>
        <h2 id="guide" className="text-2xl font-black">
          {t("Как выбрать группу")}
        </h2>
        <ul className="mt-4 list-disc space-y-2 pl-5 leading-relaxed text-muted-foreground">
          {choose.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      </div>
      <div>
        <h2 className="text-2xl font-black">
          {t("Что спросить у преподавателя")}
        </h2>
        <ul className="mt-4 list-disc space-y-2 pl-5 leading-relaxed text-muted-foreground">
          {ask.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-muted-foreground">
          {t("Контакты преподавателя откроются, когда он одобрит вашу заявку.")}
        </p>
      </div>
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
/** Группы страницы в разметке ItemList: адрес и название каждой карточки. */
function GroupList({
  title,
  groups,
  item,
  i18n,
}: {
  title: string;
  groups: PublicGroup[];
  item: { page: number; total: number };
  i18n: I18n;
}) {
  return (
    <JsonLd
      data={{
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: title,
        numberOfItems: item.total,
        itemListElement: groups.map((g, i) => ({
          "@type": "ListItem",
          position: (item.page - 1) * PAGE_SIZE + i + 1,
          url: new URL(i18n.lp(`/groups/${g.slug}`), siteOrigin()).href,
          name: g.title,
        })),
      }}
    />
  );
}
/** Общая часть подборки: крошки, заголовок, факты, группы, советы и вопросы-ответы. */
async function ListingPage({
  crumbs,
  path,
  names,
  facts,
  item,
  description,
  related,
  online,
}: {
  crumbs: { label: string; href?: string }[];
  path: string;
  names: LandingNames;
  facts: LandingFacts;
  item: { page: number; pages: number; total: number; groups: PublicGroup[] };
  /** Описание раздела от администратора — только на русском. */
  description?: string;
  related?: { href: (slug: string) => string; title: string };
  online?: { href: string; label: string };
}) {
  const i18n = await getI18n();
  const title = landingTitle(names, facts, i18n);
  const shown = description && i18n.locale === "ru";
  return (
    <Marketplace>
      <Breadcrumbs items={crumbs} here={path} />
      <h1
        className={`${shown ? "" : "mb-6 "}text-4xl font-black tracking-tight sm:text-5xl`}
      >
        {title}
      </h1>
      {shown && (
        <p className="mt-5 mb-6 max-w-3xl whitespace-pre-line leading-relaxed text-muted-foreground">
          {description}
        </p>
      )}
      <Facts
        names={names}
        facts={facts}
        i18n={i18n}
        related={related}
        online={online}
      />
      <GroupGrid groups={item.groups} />
      <GroupList title={title} groups={item.groups} item={item} i18n={i18n} />
      <Pagination
        page={item.page}
        pages={item.pages}
        href={(page) => path + (page > 1 ? `?page=${page}` : "")}
      />
      <Guide names={names} facts={facts} i18n={i18n} />
      <Faq names={names} facts={facts} i18n={i18n} page={item.page} />
    </Marketplace>
  );
}
/** Страница предмета: адрес из крошек, если у предмета она есть, иначе каталог. */
async function subjectHref(slug: string) {
  const page = (await seoTaxonomies()).some(
    (t) => t.kind === "subject" && t.slug === slug,
  );
  return page ? `/subjects/${slug}` : `/groups?subject=${slug}`;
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
  const { t } = i18n;
  const path = `/${kind === "subject" ? "subjects" : "cities"}/${item.slug}`;
  return (
    <ListingPage
      crumbs={[
        { label: t("Каталог"), href: "/groups" },
        { label: t(item.name) },
      ]}
      path={path}
      names={names}
      facts={facts}
      item={item}
      description={item.description}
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
      online={
        kind === "subject"
          ? {
              href: seoPagePath({
                kind: "subject-online",
                slug: item.slug,
                city: null,
              }),
              label: t("{subject} онлайн", { subject: t(item.name) }),
            }
          : undefined
      }
    />
  );
}
/** «Предмет в городе», например /subjects/english/almaty. */
export async function ComboLanding({ props }: { props: ComboProps }) {
  const { item, facts, names } = await loadCombo(props);
  const { t } = await getI18n();
  return (
    <ListingPage
      crumbs={[
        { label: t("Каталог"), href: "/groups" },
        {
          label: t(item.subject.name),
          href: await subjectHref(item.subject.slug),
        },
        { label: t(item.city.name) },
      ]}
      path={`/subjects/${item.subject.slug}/${item.city.slug}`}
      names={names}
      facts={facts}
      item={item}
    />
  );
}
/**
 * «Предмет онлайн» (/subjects/english/online) и подготовка к экзамену: /exams/ent,
 * /exams/ent/astana, /exams/ent/online.
 */
export async function FacetLanding({
  kind,
  props,
}: {
  kind: FacetKind;
  props: FacetProps;
}) {
  const { item, facts, names, path } = await loadFacet(kind, props);
  const { t } = await getI18n();
  const catalog = { label: t("Каталог"), href: "/groups" };
  if (kind === "subject-online")
    return (
      <ListingPage
        crumbs={[
          catalog,
          {
            label: t(item.subject!.name),
            href: await subjectHref(item.subject!.slug),
          },
          { label: t("Онлайн") },
        ]}
        path={path}
        names={names}
        facts={facts}
        item={item}
      />
    );
  const exam = item.exam!;
  const examLabel = t("Подготовка к {exam}", { exam: t(exam.name) });
  if (kind === "exam")
    return (
      <ListingPage
        crumbs={[catalog, { label: examLabel }]}
        path={path}
        names={names}
        facts={facts}
        item={item}
        related={{
          title: t("Очно по городам"),
          href: (city) =>
            seoPagePath({ kind: "exam-city", slug: exam.slug, city }),
        }}
        online={{
          href: seoPagePath({
            kind: "exam-online",
            slug: exam.slug,
            city: null,
          }),
          label: t("Подготовка к {exam} онлайн", { exam: t(exam.name) }),
        }}
      />
    );
  return (
    <ListingPage
      crumbs={[
        catalog,
        {
          label: examLabel,
          href: seoPagePath({ kind: "exam", slug: exam.slug, city: null }),
        },
        { label: item.city ? t(item.city.name) : t("Онлайн") },
      ]}
      path={path}
      names={names}
      facts={facts}
      item={item}
    />
  );
}

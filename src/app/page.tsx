import Link from "next/link";
import {
  Code2,
  Globe2,
  GraduationCap,
  Music,
  Search,
  Send,
  UserRound,
} from "lucide-react";
import { subjectStyle, tones, type Tone } from "@/components/ui/tone";
import {
  Marketplace,
  SearchForm,
  GroupGrid,
} from "@/components/catalog/marketplace";
import { Button } from "@/components/ui/button";
import { Words } from "@/components/ui/words";
import { SoftLight } from "@/components/brand/soft-light";
import {
  catalog,
  popularCategories,
  seoPages,
  seoTaxonomies,
} from "@/modules/catalog/service";
import { publicMetadata, siteOrigin } from "@/modules/catalog/seo";
import { SeoLinks } from "@/components/catalog/landing";
import { JsonLd } from "@/components/seo/json-ld";
import { getI18n } from "@/i18n/server";
export const dynamic = "force-dynamic";
export async function generateMetadata() {
  const { t } = await getI18n();
  return publicMetadata(
    t("Групповые занятия в Казахстане"),
    t(
      "Найдите групповые занятия онлайн и в вашем городе: предметы, языки, экзамены и новые навыки. Сравните расписание, стоимость и преподавателей.",
    ),
    "/",
  );
}
export default async function Home() {
  const [result, categories, taxonomy, pages, { t, lp, locale }] =
    await Promise.all([
      catalog(),
      popularCategories(),
      seoTaxonomies(),
      seoPages(),
      getI18n(),
    ]);
  // Выделенное слово заголовка стоит внутри фразы; порядок слов зависит от языка.
  const [beforeMark = "", afterMark = ""] =
    t("В {mark} компании.").split("{mark}");
  return (
    <Marketplace>
      <section className="relative flex flex-col items-center gap-5 px-0 pt-10 pb-16 text-center sm:pt-16 sm:pb-24">
        <SoftLight />
        <span
          aria-hidden
          className="dot-field top-2 left-0 -z-10 hidden h-80 w-64 lg:block"
        />
        <span
          aria-hidden
          className="dot-field right-0 bottom-2 -z-10 hidden h-72 w-60 lg:block"
        />
        <FloatingChip
          className="motion-float top-16 left-[2%] -rotate-6"
          tone="lilac"
        >
          <Music size={20} /> {t("Музыка")}
        </FloatingChip>
        <FloatingChip
          className="motion-float motion-float-2 top-28 right-[3%] rotate-[5deg]"
          tone="mint"
        >
          <Globe2 size={20} /> {t("Английский")}
        </FloatingChip>
        <FloatingChip
          className="motion-float motion-float-3 bottom-10 left-[7%] rotate-[4deg]"
          tone="sun"
        >
          <GraduationCap size={20} /> {t("ЕНТ")}
        </FloatingChip>
        <FloatingChip
          className="motion-float motion-float-4 right-[8%] bottom-8 -rotate-[4deg]"
          tone="peach"
        >
          <Code2 size={20} /> {t("Код")}
        </FloatingChip>
        <p className="motion-rise rounded-full bg-card px-4 py-1.5 text-[15px] font-bold text-muted-foreground shadow-sm">
          {t("Онлайн и в городах Казахстана")}
        </p>
        <h1 className="display max-w-[940px] text-[clamp(2.6rem,6.6vw,4.75rem)]">
          <Words
            parts={[
              t("Новые знания."),
              { br: true },
              beforeMark,
              { mark: t("хорошей") },
              afterMark,
            ]}
          />
        </h1>
        <p className="lead motion-rise motion-step-2 max-w-[600px]">
          {t(
            "Найдите свою группу: от школьных предметов и подготовки к экзаменам до языков и новых навыков.",
          )}
        </p>
        <div className="motion-rise motion-step-3 w-full max-w-[640px]">
          <SearchForm />
        </div>
        <p className="motion-rise motion-step-4 text-[15px] text-muted-foreground">
          {t("Выбирайте по расписанию, языку и бюджету.")}
        </p>
      </section>
      {categories.length > 0 && (
        <section className="flex flex-col items-center gap-3 pb-20 text-center">
          <h2 className="section-title motion-focus">
            {t("Популярные направления")}
          </h2>
          <p className="motion-focus text-muted-foreground">
            {t("По числу опубликованных групп в каталоге.")}
          </p>
          <div className="motion-cascade mt-4 flex flex-wrap justify-center gap-2.5">
            {categories.map((c) => {
              // Стиль ищется по исходному русскому названию.
              const style = subjectStyle(c.name, c.slug);
              return (
                <Link
                  href={lp(`/groups?category=${encodeURIComponent(c.slug)}`)}
                  key={c.slug}
                  className={`flex items-center gap-2.5 rounded-full py-2.5 pr-5 pl-2.5 font-bold motion-lift [--lift:-3px] hover:shadow-sm ${style.bg}`}
                >
                  <span
                    aria-hidden
                    className={`motion-wiggle grid size-9 place-items-center rounded-full bg-card ${style.ink}`}
                  >
                    <style.Icon size={20} />
                  </span>
                  {t(c.name)}
                </Link>
              );
            })}
          </div>
        </section>
      )}
      <section className="pb-24">
        <div className="motion-focus mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-1 text-sm font-bold text-primary-ink">
              {t("Найдите своё направление")}
            </p>
            <h2 className="section-title">{t("Новые группы")}</h2>
          </div>
          <Link
            href={lp("/groups")}
            className="inline-flex items-center gap-1 font-bold text-primary-hover hover:underline"
          >
            {t("Весь каталог")}{" "}
            <span aria-hidden className="motion-arrow">
              →
            </span>
          </Link>
        </div>
        {/* Сцена наклонена назад и выпрямляется при прокрутке (.motion-tilt). */}
        <div className="stage-frame">
          <div className="stage motion-tilt p-3 sm:p-6 lg:p-8">
            <GroupGrid groups={result.groups} empty="catalog" />
          </div>
        </div>
      </section>
      <section>
        <h2 className="section-title motion-focus text-center">
          {t("От интереса — к занятиям")}
        </h2>
        <ol className="motion-cascade mt-10 grid gap-5 md:grid-cols-3">
          {(
            [
              [
                "1",
                t("Найдите свою группу"),
                t("Сравните предметы, формат, расписание и стоимость."),
                Search,
                "peach",
              ],
              [
                "2",
                t("Познакомьтесь с преподавателем"),
                t("Изучите публичный профиль и программу занятий."),
                UserRound,
                "lilac",
              ],
              [
                "3",
                t("Отправьте заявку"),
                t(
                  "После одобрения преподавателя вам откроются контакты для связи.",
                ),
                Send,
                "mint",
              ],
            ] as const
          ).map(([number, title, text, Icon, tone]) => (
            // Порядок шагов передаёт <ol>; крупная цифра — оформление.
            <li
              key={number}
              className={`motion-lift relative isolate flex flex-col gap-3 overflow-hidden rounded-[2rem] p-7 sm:p-8 ${tones[tone].bg}`}
            >
              <span
                aria-hidden
                className={`absolute -top-5 right-5 -z-10 text-[8rem] leading-none font-black tracking-[-0.06em] opacity-20 ${tones[tone].ink}`}
              >
                {number}
              </span>
              <span
                aria-hidden
                className={`motion-hop grid size-14 place-items-center rounded-[1.25rem] bg-card ${tones[tone].ink}`}
              >
                <Icon size={28} />
              </span>
              <h3 className="mt-4 text-xl font-black">{title}</h3>
              <p className="text-muted-foreground">{text}</p>
            </li>
          ))}
        </ol>
      </section>
      {(taxonomy.length > 0 || pages.length > 0) && (
        <section className="mt-20">
          <h2 className="motion-focus text-2xl font-black">
            {t("По предметам и городам")}
          </h2>
          <div className="motion-cascade mt-5 flex flex-wrap gap-2.5">
            {taxonomy.map((item) => (
              <Link
                className="rounded-full bg-card px-4 py-2.5 text-sm font-bold shadow-sm hover:bg-muted"
                key={item.kind + item.slug}
                href={lp(
                  `/${item.kind === "subject" ? "subjects" : "cities"}/${item.slug}`,
                )}
              >
                {t(item.name)} <span className="motion-arrow">→</span>
              </Link>
            ))}
          </div>
          {/* Подборки от трёх групп: «предмет в городе», онлайн, экзамены. */}
          <SeoLinks
            pages={pages.slice(0, 12)}
            title={t("Популярные подборки")}
          />
        </section>
      )}
      <section className="motion-reveal mt-20 grid overflow-hidden rounded-[2.5rem] shadow-lg md:grid-cols-2">
        <div className="flex flex-col items-start gap-3.5 bg-card p-8 sm:p-11">
          <p className="text-[15px] font-bold text-lilac-ink">
            {t("Родителям")}
          </p>
          <h2 className="text-[2rem] leading-[1.15] font-black tracking-[-0.02em]">
            {t("Занятия, которые подходят вам")}
          </h2>
          <p className="text-muted-foreground">
            {t(
              "Выберите удобное время и формат. Персональные данные детей для поиска не нужны.",
            )}
          </p>
          <Button asChild variant="dark" size="lg" className="mt-2">
            <Link href={lp("/groups")}>{t("Найти занятия")}</Link>
          </Button>
        </div>
        <div className="relative isolate flex flex-col items-start gap-3.5 overflow-hidden bg-primary p-8 text-primary-foreground sm:p-11">
          <span
            aria-hidden
            className="dot-field -top-12 -right-12 -z-10 h-52 w-52 [--dot:var(--glass)]"
          />
          <p className="text-[15px] font-bold text-primary-foreground">
            {t("Преподавателям")}
          </p>
          <h2 className="text-[2rem] leading-[1.15] font-black tracking-[-0.02em]">
            {t("Делитесь тем, что знаете")}
          </h2>
          <p>
            {t(
              "Создайте аккаунт преподавателя, подготовьте группу и отправьте её на проверку.",
            )}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-3">
            <Button asChild variant="light" size="lg">
              <Link href={lp("/register?role=teacher")}>
                {t("Стать преподавателем")}
              </Link>
            </Button>
            <Link
              href={lp("/for-teachers")}
              className="font-bold underline underline-offset-4"
            >
              {t("Условия для преподавателей")}{" "}
              <span aria-hidden className="motion-arrow">
                →
              </span>
            </Link>
          </div>
        </div>
      </section>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "Organization",
              name: "synyp.kz",
              url: siteOrigin(),
              logo: new URL("/icon.svg", siteOrigin()).href,
            },
            {
              "@type": "WebSite",
              name: "synyp.kz",
              url: siteOrigin(),
              inLanguage: locale,
              potentialAction: {
                "@type": "SearchAction",
                target: `${siteOrigin()}${lp("/groups")}?q={search_term_string}`,
                "query-input": "required name=search_term_string",
              },
            },
          ],
        }}
      />
    </Marketplace>
  );
}
function FloatingChip({
  children,
  className,
  tone,
}: {
  children: React.ReactNode;
  className: string;
  tone: Tone;
}) {
  return (
    <div
      aria-hidden
      className={`absolute hidden items-center gap-2 rounded-[1.1rem] px-4 py-2.5 font-bold lg:flex ${tones[tone].bg} ${tones[tone].ink} ${className}`}
    >
      {children}
    </div>
  );
}

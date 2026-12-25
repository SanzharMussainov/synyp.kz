import { PublicReviews } from "@/components/reviews/public";
import { TeacherBadge } from "@/components/reviews/badge";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requestUser } from "@/modules/auth/page-user";
import { cache } from "react";
import {
  Marketplace,
  Breadcrumbs,
  levelText,
} from "@/components/catalog/marketplace";
import { Button } from "@/components/ui/button";
import { subjectStyle } from "@/components/ui/tone";
import { Words } from "@/components/ui/words";
import { SoftLight } from "@/components/brand/soft-light";
import { publicGroup } from "@/modules/catalog/service";
import { publicMetadata, siteOrigin } from "@/modules/catalog/seo";
import { ShareGroup } from "@/components/catalog/share";
import { JsonLd } from "@/components/seo/json-ld";
import { getI18n } from "@/i18n/server";
import type { I18n } from "@/i18n/core";
import type { PublicGroup } from "@/modules/catalog/service";
import {
  priceText,
  scheduleText,
  dateText,
  timezoneText,
  shareText,
} from "@/modules/catalog/presentation";
export const dynamic = "force-dynamic";
const load = cache(publicGroup);
type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props) {
  const g = await load((await params).slug);
  if (!g) notFound();
  const { t } = await getI18n();
  return publicMetadata(
    g.title,
    `${t(g.subjectName)} · ${g.cityName ? t(g.cityName) : t("Онлайн")} · ${t(g.teachingLanguage)}. ${g.description.slice(0, 120)}`,
    `/groups/${g.slug}`,
    !g.isDemo,
    `/groups/${g.slug}/opengraph-image`,
  );
}
const languages: Record<string, string> = {
  Русский: "ru",
  Казахский: "kk",
  Английский: "en",
};
// schema.org Course: name, price, format, city, start and rating in search results.
function courseData(g: PublicGroup, { t, lp }: I18n) {
  const origin = siteOrigin();
  const url = new URL(lp(`/groups/${g.slug}`), origin).href;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Course",
        name: g.title,
        description: g.description.slice(0, 500),
        url,
        ...(languages[g.teachingLanguage]
          ? { inLanguage: languages[g.teachingLanguage] }
          : {}),
        provider: { "@type": "Organization", name: "synyp.kz", url: origin },
        offers: {
          "@type": "Offer",
          category: "Paid",
          price: String(g.monthlyPriceTiyn / 100n),
          priceCurrency: "KZT",
          availability:
            g.availableSeats > 0
              ? "https://schema.org/InStock"
              : "https://schema.org/SoldOut",
          url,
        },
        hasCourseInstance: {
          "@type": "CourseInstance",
          courseMode: g.format === "ONLINE" ? "Online" : "Onsite",
          startDate: g.startDate.toISOString().slice(0, 10),
          instructor: { "@type": "Person", name: g.teacherName },
          ...(g.format === "OFFLINE" && g.cityName
            ? {
                location: {
                  "@type": "Place",
                  name: t(g.cityName),
                  address: {
                    "@type": "PostalAddress",
                    addressLocality: t(g.cityName),
                    addressCountry: "KZ",
                  },
                },
              }
            : {}),
        },
        ...(g.reviewCount > 0
          ? {
              aggregateRating: {
                "@type": "AggregateRating",
                ratingValue: (g.ratingSum / g.reviewCount).toFixed(1),
                reviewCount: g.reviewCount,
              },
            }
          : {}),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          [t("Главная"), "/"],
          [t("Каталог"), "/groups"],
          [g.title, `/groups/${g.slug}`],
        ].map(([name, path = "/"], i) => ({
          "@type": "ListItem",
          position: i + 1,
          name,
          item: new URL(lp(path), origin).href,
        })),
      },
    ],
  };
}
export default async function Group({ params }: Props) {
  const [g, user, i18n] = await Promise.all([
    load((await params).slug),
    requestUser(),
    getI18n(),
  ]);
  if (!g) notFound();
  const { t, lp, locale } = i18n;
  const canApply =
    !g.isDemo && g.availableSeats > 0 && (!user || user.role === "PARENT");
  // Стиль ищется по исходному русскому названию (docs/I18N.md).
  const style = subjectStyle(
    `${g.subjectName} ${g.categoryName}`,
    g.subjectSlug,
  );
  return (
    <Marketplace>
      <Breadcrumbs
        items={[{ label: t("Каталог"), href: "/groups" }, { label: g.title }]}
      />
      <div className="grid items-start gap-8 lg:grid-cols-[1fr_360px]">
        <article className="min-w-0">
          <div className="relative">
            <SoftLight tones={[style.tone, "sun"]} className="opacity-80" />
            <p
              className={`motion-rise inline-flex items-center gap-2.5 rounded-full py-1.5 pr-4 pl-1.5 text-sm font-bold ${style.bg} ${style.ink}`}
            >
              <span
                aria-hidden
                className="grid size-8 shrink-0 place-items-center rounded-full bg-card"
              >
                <style.Icon size={18} />
              </span>
              <span>
                {t(g.subjectName)} ·{" "}
                {g.format === "ONLINE"
                  ? t("Онлайн")
                  : g.cityName && t(g.cityName)}
                {g.isDemo ? ` · ${t("Демо — синтетическая группа")}` : ""}
              </span>
            </p>
            <h1 className="display mt-4 text-[clamp(2rem,4.6vw,3.5rem)] break-words">
              <Words parts={[g.title]} />
            </h1>
            <p className="motion-rise motion-step-2 mt-4 text-muted-foreground">
              {levelText(g, t)}
            </p>
          </div>
          {/* На телефоне цена и запись видны сразу, а не под всем описанием. */}
          <div className="motion-rise motion-step-3 mt-5 flex items-center justify-between gap-4 rounded-2xl bg-card p-4 shadow-soft lg:hidden">
            <div>
              <p className="text-2xl font-black">
                {priceText(g.monthlyPriceTiyn)}
                <span className="text-sm font-semibold text-muted-foreground">
                  {" "}
                  {t("/ месяц")}
                </span>
              </p>
              <p
                className={`text-sm font-bold ${g.availableSeats > 0 ? "text-mint-ink" : "text-peach-ink"}`}
              >
                {g.availableSeats > 0
                  ? t("Свободно мест: {n}", { n: g.availableSeats })
                  : t("Мест пока нет")}
              </p>
            </div>
            {canApply && (
              <Button asChild>
                <a href="#apply">{t("Записаться")}</a>
              </Button>
            )}
          </div>
          <section className="motion-reveal mt-8 rounded-2xl bg-card p-6 shadow-soft">
            <h2 className="text-xl font-black">{t("О занятиях")}</h2>
            <p className="mt-4 whitespace-pre-line leading-relaxed break-words">
              {g.description}
            </p>
          </section>
          <section className="motion-reveal mt-6 rounded-2xl bg-card p-6 shadow-soft">
            <h2 className="text-xl font-black">{t("Расписание и формат")}</h2>
            <dl className="mt-5 grid gap-5 sm:grid-cols-2">
              {[
                [t("Расписание"), scheduleText(g.schedule, locale)],
                [t("Время"), timezoneText(g.timezone, locale)],
                [t("Начало"), dateText(g.startDate, locale)],
                ...(g.trialLesson
                  ? [[t("Пробное занятие"), t("Первое занятие бесплатно")]]
                  : []),
                [t("Язык преподавания"), t(g.teachingLanguage)],
                [
                  t("Место"),
                  g.format === "ONLINE"
                    ? t("Онлайн")
                    : `${g.cityName && t(g.cityName)}${g.venue ? `, ${g.venue}` : ""}`,
                ],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className="mt-1 font-medium break-words">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="motion-reveal mt-6 rounded-2xl bg-warm p-6">
            <h2 className="text-sm text-muted-foreground">
              {t("Преподаватель")}
            </h2>
            <Link
              href={lp(`/teachers/${g.teacherSlug}`)}
              className="mt-2 inline-block text-xl font-bold text-primary-hover underline underline-offset-4"
            >
              {g.teacherName} → <TeacherBadge group={g} />
            </Link>
            <p className="mt-3 text-sm">
              {t("Контактные данные не публикуются в открытом доступе.")}
            </p>
          </section>
          {!g.isDemo && (
            <section className="motion-reveal mt-6 rounded-2xl bg-card p-6 shadow-soft">
              <h2 className="text-xl font-black">{t("Поделиться")}</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                {t(
                  "Отправьте группу другим родителям — в чате появится карточка с временем и ценой.",
                )}
              </p>
              <ShareGroup
                url={new URL(lp(`/groups/${g.slug}`), siteOrigin()).href}
                text={shareText(g, locale)}
              />
            </section>
          )}
        </article>
        <aside
          id="apply"
          aria-label={t("Стоимость и запись")}
          className="motion-rise motion-step-3 scroll-mt-6 rounded-[2rem] bg-card p-6 shadow-glow lg:sticky lg:top-24"
        >
          <p className="text-sm text-muted-foreground">
            {t("Стоимость в месяц")}
          </p>
          <p className="mt-1 text-4xl font-black tracking-[-0.03em]">
            {priceText(g.monthlyPriceTiyn)}
          </p>
          {g.trialLesson && (
            <p className="mt-3 inline-block rounded-full bg-mint px-3 py-1 text-sm font-bold text-mint-ink">
              {t("Первое занятие бесплатно")}
            </p>
          )}
          <p
            className={`mt-5 border-t-[1.5px] border-dashed pt-5 text-sm font-bold ${g.availableSeats > 0 ? "text-mint-ink" : "text-peach-ink"}`}
          >
            {t("Свободно мест: {n} из {total}", {
              n: g.availableSeats,
              total: g.capacity,
            })}
          </p>
          {canApply && user && (
            <Button asChild size="lg" className="mt-5 w-full">
              <Link href={lp(`/parent/apply/${g.slug}`)}>
                {t("Подать заявку")}
              </Link>
            </Button>
          )}
          {canApply && !user && (
            <div className="mt-5 grid gap-3">
              {/* Длинные подписи переносятся: на экране 375 px в карточке около 295 px. */}
              <Button
                asChild
                size="lg"
                className="h-auto min-h-13 w-full whitespace-normal text-center"
              >
                <Link href={lp(`/groups/${g.slug}/apply`)}>
                  {t("Оставить заявку без регистрации")}
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className="h-auto min-h-13 w-full whitespace-normal text-center"
              >
                <Link
                  // Возврат после входа — на той же языковой версии.
                  href={lp(
                    `/login?next=${encodeURIComponent(lp(`/parent/apply/${g.slug}`))}`,
                  )}
                >
                  {t("Войти и подать заявку")}
                </Link>
              </Button>
            </div>
          )}
          <div
            id="application-info"
            className="mt-4 scroll-mt-6 rounded-2xl bg-muted p-4 text-sm leading-relaxed"
          >
            <p className="font-semibold">
              {g.isDemo
                ? t("Демо-группа: запись недоступна")
                : g.availableSeats < 1
                  ? t("Свободных мест пока нет")
                  : t("Заявка от родителя")}
            </p>
            <p className="mt-2">
              {t(
                "Место выделяется после одобрения преподавателем. Контакты доступны только участникам.",
              )}
              {user && user.role !== "PARENT"
                ? ` ${t("Заявку отправляет родитель.")}`
                : ""}
            </p>
            {!user && (
              <>
                <p className="mt-2">
                  {t(
                    "Хотите следить за статусом заявки — зарегистрируйтесь. Без регистрации заявку тоже можно оставить, но вы не увидите, принял ли её преподаватель: если одобрит, он напишет вам в WhatsApp.",
                  )}
                </p>
                <p className="mt-3">
                  <Link
                    href={lp(
                      `/register?next=${encodeURIComponent(lp(`/parent/apply/${g.slug}`))}`,
                    )}
                    className="text-primary-ink underline"
                  >
                    {t("Создать аккаунт родителя")}
                  </Link>
                </p>
              </>
            )}
          </div>
        </aside>
      </div>
      <PublicReviews slug={g.teacherSlug} />
      {!g.isDemo && <JsonLd data={courseData(g, i18n)} />}
    </Marketplace>
  );
}

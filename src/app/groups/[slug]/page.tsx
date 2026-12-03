import { PublicReviews } from "@/components/reviews/public";
import { TeacherBadge } from "@/components/reviews/badge";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { currentUser } from "@/modules/auth/service";
import { cache } from "react";
import { Marketplace, Breadcrumbs } from "@/components/catalog/marketplace";
import { Button } from "@/components/ui/button";
import { subjectStyle } from "@/components/ui/tone";
import { publicGroup } from "@/modules/catalog/service";
import { publicMetadata, siteOrigin } from "@/modules/catalog/seo";
import { ShareGroup } from "@/components/catalog/share";
import { JsonLd } from "@/components/seo/json-ld";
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
  return publicMetadata(
    g.title,
    `${g.subjectName} · ${g.cityName || "Онлайн"} · ${g.teachingLanguage}. ${g.description.slice(0, 120)}`,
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
function courseData(g: PublicGroup) {
  const origin = siteOrigin();
  const url = new URL(`/groups/${g.slug}`, origin).href;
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
                  name: g.cityName,
                  address: {
                    "@type": "PostalAddress",
                    addressLocality: g.cityName,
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
          ["Главная", "/"],
          ["Каталог", "/groups"],
          [g.title, `/groups/${g.slug}`],
        ].map(([name, path = "/"], i) => ({
          "@type": "ListItem",
          position: i + 1,
          name,
          item: new URL(path, origin).href,
        })),
      },
    ],
  };
}
export default async function Group({ params }: Props) {
  const [g, user] = await Promise.all([
    load((await params).slug),
    currentUser(await headers()),
  ]);
  if (!g) notFound();
  const canApply =
    !g.isDemo && g.availableSeats > 0 && (!user || user.role === "PARENT");
  const style = subjectStyle(
    `${g.subjectName} ${g.categoryName}`,
    g.subjectSlug,
  );
  return (
    <Marketplace>
      <Breadcrumbs
        items={[{ label: "Каталог", href: "/groups" }, { label: g.title }]}
      />
      <div className="grid items-start gap-8 lg:grid-cols-[1fr_360px]">
        <article className="min-w-0">
          <p
            className={`inline-flex items-center gap-2.5 rounded-full py-1.5 pr-4 pl-1.5 text-sm font-bold ${style.bg} ${style.ink}`}
          >
            <span
              aria-hidden
              className="grid size-8 shrink-0 place-items-center rounded-full bg-card"
            >
              <style.Icon size={18} />
            </span>
            <span>
              {g.subjectName} · {g.format === "ONLINE" ? "Онлайн" : g.cityName}
              {g.isDemo ? " · Демо — синтетическая группа" : ""}
            </span>
          </p>
          <h1 className="mt-4 text-3xl leading-[1.08] font-black tracking-tight sm:text-5xl">
            {g.title}
          </h1>
          <p className="mt-4 text-muted-foreground">
            {[g.levelName, g.examName, g.examComponentName, g.examSpecification]
              .filter(Boolean)
              .join(" · ") || "Открытый уровень"}
          </p>
          {/* На телефоне цена и запись видны сразу, а не под всем описанием. */}
          <div className="mt-5 flex items-center justify-between gap-4 rounded-2xl bg-card p-4 shadow-soft lg:hidden">
            <div>
              <p className="text-2xl font-black">
                {priceText(g.monthlyPriceTiyn)}
                <span className="text-sm font-semibold text-muted-foreground">
                  {" "}
                  / месяц
                </span>
              </p>
              <p
                className={`text-sm font-bold ${g.availableSeats > 0 ? "text-mint-ink" : "text-peach-ink"}`}
              >
                {g.availableSeats > 0
                  ? `Свободно мест: ${g.availableSeats}`
                  : "Мест пока нет"}
              </p>
            </div>
            {canApply && (
              <Button asChild>
                <a href="#apply">Записаться</a>
              </Button>
            )}
          </div>
          <section className="mt-8 rounded-2xl bg-card shadow-soft p-6">
            <h2 className="text-xl font-black">О занятиях</h2>
            <p className="mt-4 whitespace-pre-line leading-relaxed break-words">
              {g.description}
            </p>
          </section>
          <section className="mt-6 rounded-2xl bg-card shadow-soft p-6">
            <h2 className="text-xl font-black">Расписание и формат</h2>
            <dl className="mt-5 grid gap-5 sm:grid-cols-2">
              {[
                ["Расписание", scheduleText(g.schedule)],
                ["Время", timezoneText(g.timezone)],
                ["Начало", dateText(g.startDate)],
                ...(g.trialLesson
                  ? [["Пробное занятие", "Первое занятие бесплатно"]]
                  : []),
                ["Язык преподавания", g.teachingLanguage],
                [
                  "Место",
                  g.format === "ONLINE"
                    ? "Онлайн"
                    : `${g.cityName}${g.venue ? `, ${g.venue}` : ""}`,
                ],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className="mt-1 font-medium break-words">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="mt-6 rounded-2xl bg-warm p-6">
            <h2 className="text-sm text-muted-foreground">Преподаватель</h2>
            <Link
              href={`/teachers/${g.teacherSlug}`}
              className="mt-2 inline-block text-xl font-bold text-primary-hover underline underline-offset-4"
            >
              {g.teacherName} → <TeacherBadge group={g} />
            </Link>
            <p className="mt-3 text-sm">
              Контактные данные не публикуются в открытом доступе.
            </p>
          </section>
          {!g.isDemo && (
            <section className="mt-6 rounded-2xl bg-card p-6 shadow-soft">
              <h2 className="text-xl font-black">Поделиться</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Отправьте группу другим родителям — в чате появится карточка с
                временем и ценой.
              </p>
              <ShareGroup
                url={new URL(`/groups/${g.slug}`, siteOrigin()).href}
                text={shareText(g)}
              />
            </section>
          )}
        </article>
        <aside
          id="apply"
          aria-label="Стоимость и запись"
          className="scroll-mt-6 rounded-[2rem] bg-card p-6 shadow-md lg:sticky lg:top-6"
        >
          <p className="text-sm text-muted-foreground">Стоимость в месяц</p>
          <p className="mt-1 text-4xl font-black">
            {priceText(g.monthlyPriceTiyn)}
          </p>
          {g.trialLesson && (
            <p className="mt-3 inline-block rounded-full bg-mint px-3 py-1 text-sm font-bold text-mint-ink">
              Первое занятие бесплатно
            </p>
          )}
          <p
            className={`mt-5 border-t-[1.5px] border-dashed pt-5 text-sm font-bold ${g.availableSeats > 0 ? "text-mint-ink" : "text-peach-ink"}`}
          >
            Свободно мест: {g.availableSeats} из {g.capacity}
          </p>
          {canApply && user && (
            <Button asChild size="lg" className="mt-5 w-full">
              <Link href={`/parent/apply/${g.slug}`}>Подать заявку</Link>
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
                <Link href={`/groups/${g.slug}/apply`}>
                  Оставить заявку без регистрации
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className="h-auto min-h-13 w-full whitespace-normal text-center"
              >
                <Link
                  href={`/login?next=${encodeURIComponent(`/parent/apply/${g.slug}`)}`}
                >
                  Войти и подать заявку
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
                ? "Демо-группа: запись недоступна"
                : g.availableSeats < 1
                  ? "Свободных мест пока нет"
                  : "Заявка от родителя"}
            </p>
            <p className="mt-2">
              Место выделяется после одобрения преподавателем. Контакты доступны
              только участникам.
              {user && user.role !== "PARENT"
                ? " Заявку отправляет родитель."
                : ""}
            </p>
            {!user && (
              <>
                <p className="mt-2">
                  Хотите следить за статусом заявки — зарегистрируйтесь. Без
                  регистрации заявку тоже можно оставить, но вы не увидите,
                  принял ли её преподаватель: если одобрит, он напишет вам в
                  WhatsApp.
                </p>
                <p className="mt-3">
                  <Link href="/register" className="text-primary-ink underline">
                    Создать аккаунт родителя
                  </Link>
                </p>
              </>
            )}
          </div>
        </aside>
      </div>
      <PublicReviews slug={g.teacherSlug} />
      {!g.isDemo && <JsonLd data={courseData(g)} />}
    </Marketplace>
  );
}

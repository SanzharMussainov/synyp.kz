import { TeacherBadge } from "@/components/reviews/badge";
import Link from "next/link";
import { subjectStyle } from "@/components/ui/tone";
import { BookOpen, MapPin, Clock3, Users, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LogoMark } from "@/components/brand/logo-mark";
import { JsonLd } from "@/components/seo/json-ld";
import { siteOrigin } from "@/modules/catalog/seo";
import { appConfig } from "@/lib/config";
import { getI18n } from "@/i18n/server";
import type { I18n } from "@/i18n/core";
import { demoAllowed, type PublicGroup } from "@/modules/catalog/service";
import {
  priceText,
  scheduleText,
  timezoneText,
} from "@/modules/catalog/presentation";
export async function Marketplace({ children }: { children: React.ReactNode }) {
  const { t, lp } = await getI18n();
  const [brand, zone] = brandParts();
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-8">
      {demoAllowed() && (
        <aside
          aria-label={t("Демонстрационный режим")}
          className="mt-2 rounded-2xl border border-sun-line bg-sun px-5 py-3 text-sm text-sun-ink"
        >
          {t(
            "Демонстрационный режим. Карточки с отметкой «Демо» — синтетические примеры, запись недоступна.",
          )}
        </aside>
      )}
      <main id="main" className="min-h-[65vh]">
        {children}
      </main>
      <footer className="motion-reveal mt-24 mb-6 flex flex-wrap items-start justify-between gap-x-10 gap-y-8 rounded-[2.5rem] bg-warm px-6 py-10 sm:px-10 sm:py-12">
        <div className="max-w-xs">
          <p className="flex items-center gap-2.5 text-xl font-black">
            <LogoMark className="size-9" />
            <span>
              {brand}
              <span className="text-primary">{zone}</span>
            </span>
          </p>
          <p className="mt-3 text-muted-foreground">
            {t("Групповые занятия в Казахстане")}
          </p>
        </div>
        <nav
          aria-label={t("Дополнительные ссылки")}
          className="flex flex-wrap gap-x-6 gap-y-3 font-bold sm:grid sm:grid-cols-3 sm:gap-x-10 [&_a]:text-primary-hover [&_a:hover]:underline [&_a:hover]:underline-offset-4"
        >
          <Link href={lp("/groups")}>{t("Найти занятия")}</Link>
          <Link href={lp("/for-teachers")}>{t("Преподавателям")}</Link>
          <Link href={lp("/help")}>{t("Помощь")}</Link>
          <Link href={lp("/privacy")}>{t("Конфиденциальность")}</Link>
          <Link href={lp("/terms")}>{t("Условия")}</Link>
        </nav>
      </footer>
    </div>
  );
}
/** synyp.kz → «synyp» и «.kz»: зона выделяется цветом, как в шапке. */
function brandParts() {
  const dot = appConfig.brandName.lastIndexOf(".");
  return dot > 0
    ? [appConfig.brandName.slice(0, dot), appConfig.brandName.slice(dot)]
    : [appConfig.brandName, ""];
}
export async function SearchForm() {
  const { t, lp } = await getI18n();
  return (
    <form
      action={lp("/groups")}
      method="get"
      role="search"
      // У поля своей рамки нет: в фокусе обводится вся «таблетка» поиска (WCAG 2.4.7).
      className="flex w-full flex-col gap-2 rounded-[2rem] bg-card p-2 shadow-glow outline-offset-2 outline-ring has-[input:focus-visible]:outline-2 sm:flex-row sm:rounded-full"
    >
      <label className="flex min-w-0 flex-1 items-center gap-3 px-4">
        <Search
          size={22}
          className="shrink-0 text-muted-foreground"
          aria-hidden
        />
        <span className="sr-only">{t("Предмет или название занятия")}</span>
        <input
          name="q"
          maxLength={120}
          placeholder={t("Предмет или навык…")}
          className="min-w-0 flex-1 rounded-full border-0 bg-transparent py-3 text-base outline-none focus-visible:outline-none sm:text-lg"
        />
      </label>
      <Button size="lg" type="submit">
        {t("Найти занятия")}
      </Button>
    </form>
  );
}
/** Класс или уровень, экзамен и его раздел (справочники) — или «Открытый уровень». */
export function levelText(
  g: Pick<
    PublicGroup,
    "levelName" | "examName" | "examComponentName" | "examSpecification"
  >,
  t: I18n["t"],
) {
  return (
    [g.levelName, g.examName, g.examComponentName, g.examSpecification]
      .filter((name): name is string => !!name)
      .map((name) => t(name))
      .join(" · ") || t("Открытый уровень")
  );
}
export async function GroupCard({ group: g }: { group: PublicGroup }) {
  const { t, lp, locale } = await getI18n();
  // Стиль ищется по исходному русскому названию (docs/I18N.md).
  const style = subjectStyle(
    `${g.subjectName} ${g.categoryName}`,
    g.subjectSlug,
  );
  return (
    <article className="motion-lift flex h-full flex-col overflow-hidden rounded-[2rem] bg-card shadow-soft hover:shadow-lg">
      <div
        className={`relative flex items-center justify-between gap-3 p-5 ${style.bg}`}
      >
        <span
          aria-hidden
          className={`motion-wiggle grid size-14 shrink-0 place-items-center rounded-[1.25rem] bg-card ${style.ink}`}
        >
          <style.Icon size={28} />
        </span>
        <div className="flex flex-wrap justify-end gap-2 text-sm font-bold">
          {g.isDemo && (
            <span className="rounded-full bg-card px-3.5 py-1.5 text-sun-ink">
              {t("Демо")}
            </span>
          )}
          {g.trialLesson && (
            <span className="rounded-full bg-card px-3.5 py-1.5 text-mint-ink">
              {t("Пробное бесплатно")}
            </span>
          )}
          <span className="rounded-full bg-card px-3.5 py-1.5">
            {g.format === "ONLINE" ? t("Онлайн") : t("Офлайн")}
          </span>
        </div>
        <span
          aria-hidden
          className="motion-appear absolute right-5 -bottom-4 grid size-9 place-items-center rounded-full bg-primary font-black text-primary-foreground shadow-md"
        >
          →
        </span>
      </div>
      <div className="flex flex-1 flex-col p-5 sm:p-6">
        <p className={`text-sm font-bold ${style.ink}`}>
          <span>{t(g.subjectName)}</span>
          <span>
            {" · "}
            {levelText(g, t)}
          </span>
        </p>
        <h3 className="mt-2 text-[22px] leading-tight font-black">
          <Link className="hover:text-primary" href={lp(`/groups/${g.slug}`)}>
            {g.title}
          </Link>
        </h3>
        <p className="mt-3 text-sm text-muted-foreground">
          {t("Преподаватель:")}{" "}
          <Link
            href={lp(`/teachers/${g.teacherSlug}`)}
            className="font-semibold text-foreground underline underline-offset-4"
          >
            {g.teacherName}
          </Link>
        </p>
        <TeacherBadge group={g} />
        <dl className="mt-3 space-y-2.5 text-[15px]">
          <div className="flex gap-2.5">
            <MapPin
              size={18}
              className={`mt-0.5 shrink-0 ${style.ink}`}
              aria-hidden
            />
            <dt className="sr-only">{t("Место и язык")}</dt>
            <dd>
              {g.cityName ? t(g.cityName) : t("Из любого города")} ·{" "}
              {t(g.teachingLanguage)}
            </dd>
          </div>
          <div className="flex gap-2.5">
            <Clock3
              size={18}
              className={`mt-0.5 shrink-0 ${style.ink}`}
              aria-hidden
            />
            <dt className="sr-only">{t("Расписание")}</dt>
            <dd>
              {scheduleText(g.schedule, locale)}
              <span className="block text-xs">
                {t("Занятий в неделю: {count} · длительность: {minutes} мин.", {
                  count: g.schedule.length,
                  minutes: [
                    ...new Set(
                      g.schedule.map((s) => s.endMinute - s.startMinute),
                    ),
                  ].join(" / "),
                })}
              </span>
              <span className="block text-xs text-muted-foreground">
                {timezoneText(g.timezone, locale)}
              </span>
            </dd>
          </div>
          <div className="flex gap-2.5">
            <Users
              size={18}
              className={`mt-0.5 shrink-0 ${g.availableSeats > 0 ? "text-mint-ink" : "text-peach-ink"}`}
              aria-hidden
            />
            <dt className="sr-only">{t("Свободные места")}</dt>
            <dd
              className={`font-bold ${g.availableSeats > 0 ? "text-mint-ink" : "text-peach-ink"}`}
            >
              {g.availableSeats > 0
                ? t("Свободно {n} из {total} мест", {
                    n: g.availableSeats,
                    total: g.capacity,
                  })
                : t("Свободных мест пока нет")}
            </dd>
          </div>
        </dl>
        <div className="mt-auto pt-5">
          <div className="flex flex-wrap items-end justify-between gap-3 border-t-[1.5px] border-dashed pt-4">
            <p className="text-[23px] leading-tight font-black">
              {g.lessonPriceTiyn && (
                <span className="block text-sm font-bold">
                  {t("{price} за занятие", {
                    price: priceText(g.lessonPriceTiyn),
                  })}
                </span>
              )}
              {priceText(g.monthlyPriceTiyn)}
              <span className="ml-1 text-sm font-normal text-muted-foreground">
                {t("/ месяц")}
              </span>
            </p>
            <Button asChild variant="dark">
              <Link href={lp(`/groups/${g.slug}`)}>{t("Подробнее")}</Link>
            </Button>
          </div>
        </div>
      </div>
    </article>
  );
}
/** Почему список пуст: не подошли фильтры, каталог ещё пуст, у преподавателя нет групп. */
type EmptyReason = "filters" | "catalog" | "teacher";
export async function GroupGrid({
  groups,
  empty = "filters",
}: {
  groups: PublicGroup[];
  empty?: EmptyReason;
}) {
  const { t, lp } = await getI18n();
  const [title, text, href, link] = {
    filters: [
      t("Пока нет подходящих занятий"),
      t(
        "Попробуйте изменить условия поиска. Здесь появятся группы после публикации и проверки.",
      ),
      "/groups",
      t("Сбросить фильтры"),
    ],
    catalog: [
      t("Скоро здесь появятся группы"),
      t(
        "Преподаватели готовят занятия, а мы проверяем каждую группу перед публикацией. Ведёте занятия сами? Разместите группу бесплатно.",
      ),
      "/for-teachers",
      t("Условия для преподавателей"),
    ],
    teacher: [
      t("Сейчас нет опубликованных групп"),
      t("Посмотрите занятия других преподавателей в каталоге."),
      "/groups",
      t("Весь каталог"),
    ],
  }[empty] as [string, string, string, string];
  if (!groups.length)
    return (
      <div className="rounded-[2rem] border-2 border-dashed bg-card p-10 text-center">
        <span
          aria-hidden
          className="mx-auto mb-4 grid size-16 place-items-center rounded-[1.4rem] bg-peach text-peach-ink"
        >
          <BookOpen size={30} />
        </span>
        <h2 className="text-xl font-black">{title}</h2>
        <p className="mx-auto mt-3 max-w-md text-muted-foreground">{text}</p>
        <Link
          href={lp(href)}
          className="mt-5 inline-block font-bold text-primary-ink underline"
        >
          {link}
        </Link>
      </div>
    );
  return (
    <div className="motion-cascade grid gap-6 md:grid-cols-2 xl:grid-cols-3">
      {groups.map((g) => (
        <GroupCard key={g.id} group={g} />
      ))}
    </div>
  );
}
/** href(page) — адрес без языка: ссылку на языке страницы строит lp(). */
export async function Pagination({
  page,
  pages,
  href,
}: {
  page: number;
  pages: number;
  href: (page: number) => string;
}) {
  if (pages <= 1) return null;
  const { t, lp } = await getI18n();
  return (
    <nav
      aria-label={t("Страницы каталога")}
      className="mt-8 flex flex-wrap items-center justify-center gap-4"
    >
      {page > 1 && (
        <Button asChild variant="outline">
          <Link href={lp(href(page - 1))} rel="prev">
            {t("← Назад")}
          </Link>
        </Button>
      )}
      <span className="text-sm" aria-current="page">
        {t("Страница {page} из {pages}", { page, pages })}
      </span>
      {page < pages && (
        <Button asChild variant="outline">
          <Link href={lp(href(page + 1))} rel="next">
            {t("Далее →")}
          </Link>
        </Button>
      )}
    </nav>
  );
}
/**
 * Подписи — уже переведённые. Адреса — без языка или уже с ним: lp() добавляет /kk
 * один раз. here — адрес текущей страницы: тогда крошки идут и в разметку
 * BreadcrumbList для поиска.
 */
export async function Breadcrumbs({
  items,
  here,
}: {
  items: { label: string; href?: string }[];
  here?: string;
}) {
  const { t, lp } = await getI18n();
  const trail = [{ label: t("Главная"), href: "/" }, ...items];
  return (
    <>
      {here && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: trail.map((item, i) => ({
              "@type": "ListItem",
              position: i + 1,
              name: item.label,
              item: new URL(lp(item.href ?? here), siteOrigin()).href,
            })),
          }}
        />
      )}
      <nav
        aria-label={t("Хлебные крошки")}
        className="py-5 text-sm font-semibold text-muted-foreground [&_a:hover]:text-primary"
      >
        <ol className="flex flex-wrap gap-2">
          <li>
            <Link href={lp("/")}>{t("Главная")}</Link>
          </li>
          {items.map((item, i) => (
            <li key={i}>
              <span aria-hidden className="mr-2">
                /
              </span>
              {item.href ? (
                <Link href={lp(item.href)}>{item.label}</Link>
              ) : (
                <span aria-current="page">{item.label}</span>
              )}
            </li>
          ))}
        </ol>
      </nav>
    </>
  );
}

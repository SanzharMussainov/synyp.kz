import { TeacherBadge } from "@/components/reviews/badge";
import Link from "next/link";
import { subjectStyle } from "@/components/ui/tone";
import { BookOpen, MapPin, Clock3, Users, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { appConfig } from "@/lib/config";
import { demoAllowed, type PublicGroup } from "@/modules/catalog/service";
import {
  priceText,
  scheduleText,
  timezoneText,
} from "@/modules/catalog/presentation";
export function Marketplace({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-8">
      {demoAllowed() && (
        <aside
          aria-label="Демонстрационный режим"
          className="mt-2 rounded-2xl border border-sun-line bg-sun px-5 py-3 text-sm text-sun-ink"
        >
          Демонстрационный режим. Карточки с отметкой «Демо» — синтетические
          примеры, запись недоступна.
        </aside>
      )}
      <main id="main" className="min-h-[65vh]">
        {children}
      </main>
      <footer className="mt-20 flex flex-wrap justify-between gap-5 pt-2 pb-10 text-sm text-muted-foreground">
        <div>
          <p className="font-bold text-foreground">{appConfig.brandName}</p>
          <p className="mt-1">Групповые занятия в Казахстане</p>
        </div>
        <nav
          aria-label="Дополнительные ссылки"
          className="flex flex-wrap gap-5 font-semibold [&_a]:text-primary-hover [&_a:hover]:underline"
        >
          <Link href="/groups">Найти занятия</Link>
          <Link href="/for-teachers">Преподавателям</Link>
          <Link href="/help">Помощь</Link>
          <Link href="/privacy">Конфиденциальность</Link>
          <Link href="/terms">Условия</Link>
        </nav>
      </footer>
    </div>
  );
}
export function SearchForm() {
  return (
    <form
      action="/groups"
      method="get"
      role="search"
      className="flex w-full flex-col gap-2 rounded-[2rem] bg-card p-2 shadow-glow sm:flex-row sm:rounded-full"
    >
      <label className="flex min-w-0 flex-1 items-center gap-3 px-4">
        <Search
          size={22}
          className="shrink-0 text-muted-foreground"
          aria-hidden
        />
        <span className="sr-only">Предмет или название занятия</span>
        <input
          name="q"
          maxLength={120}
          placeholder="Предмет или навык…"
          className="min-w-0 flex-1 rounded-full border-0 bg-transparent py-3 text-base outline-none focus-visible:outline-none sm:text-lg"
        />
      </label>
      <Button size="lg" type="submit">
        Найти занятия
      </Button>
    </form>
  );
}
export function GroupCard({ group: g }: { group: PublicGroup }) {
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
              Демо
            </span>
          )}
          {g.trialLesson && (
            <span className="rounded-full bg-card px-3.5 py-1.5 text-mint-ink">
              Пробное бесплатно
            </span>
          )}
          <span className="rounded-full bg-card px-3.5 py-1.5">
            {g.format === "ONLINE" ? "Онлайн" : "Офлайн"}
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
          <span>{g.subjectName}</span>
          <span>
            {" · "}
            {[g.levelName, g.examName, g.examComponentName, g.examSpecification]
              .filter(Boolean)
              .join(" · ") || "Открытый уровень"}
          </span>
        </p>
        <h3 className="mt-2 text-[22px] leading-tight font-black">
          <Link className="hover:text-primary" href={`/groups/${g.slug}`}>
            {g.title}
          </Link>
        </h3>
        <p className="mt-3 text-sm text-muted-foreground">
          Преподаватель:{" "}
          <Link
            href={`/teachers/${g.teacherSlug}`}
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
            <dt className="sr-only">Место и язык</dt>
            <dd>
              {g.cityName || "Из любого города"} · {g.teachingLanguage}
            </dd>
          </div>
          <div className="flex gap-2.5">
            <Clock3
              size={18}
              className={`mt-0.5 shrink-0 ${style.ink}`}
              aria-hidden
            />
            <dt className="sr-only">Расписание</dt>
            <dd>
              {scheduleText(g.schedule)}
              <span className="block text-xs">
                Занятий в неделю: {g.schedule.length} · длительность:{" "}
                {[
                  ...new Set(
                    g.schedule.map((s) => s.endMinute - s.startMinute),
                  ),
                ].join(" / ")}{" "}
                мин.
              </span>
              <span className="block text-xs text-muted-foreground">
                {timezoneText(g.timezone)}
              </span>
            </dd>
          </div>
          <div className="flex gap-2.5">
            <Users
              size={18}
              className={`mt-0.5 shrink-0 ${g.availableSeats > 0 ? "text-mint-ink" : "text-peach-ink"}`}
              aria-hidden
            />
            <dt className="sr-only">Свободные места</dt>
            <dd
              className={`font-bold ${g.availableSeats > 0 ? "text-mint-ink" : "text-peach-ink"}`}
            >
              {g.availableSeats > 0
                ? `Свободно ${g.availableSeats} из ${g.capacity} мест`
                : "Свободных мест пока нет"}
            </dd>
          </div>
        </dl>
        <div className="mt-auto pt-5">
          <div className="flex flex-wrap items-end justify-between gap-3 border-t-[1.5px] border-dashed pt-4">
            <p className="text-[23px] leading-tight font-black">
              {g.lessonPriceTiyn && (
                <span className="block text-sm font-bold">
                  {priceText(g.lessonPriceTiyn)} за занятие
                </span>
              )}
              {priceText(g.monthlyPriceTiyn)}
              <span className="ml-1 text-sm font-normal text-muted-foreground">
                / месяц
              </span>
            </p>
            <Button asChild variant="dark">
              <Link href={`/groups/${g.slug}`}>Подробнее</Link>
            </Button>
          </div>
        </div>
      </div>
    </article>
  );
}
export function GroupGrid({ groups }: { groups: PublicGroup[] }) {
  if (!groups.length)
    return (
      <div className="rounded-[2rem] border-2 border-dashed bg-card p-10 text-center">
        <span
          aria-hidden
          className="mx-auto mb-4 grid size-16 place-items-center rounded-[1.4rem] bg-peach text-peach-ink"
        >
          <BookOpen size={30} />
        </span>
        <h2 className="text-xl font-black">Пока нет подходящих занятий</h2>
        <p className="mx-auto mt-3 max-w-md text-muted-foreground">
          Попробуйте изменить условия поиска. Здесь появятся группы после
          публикации и проверки.
        </p>
        <Link
          href="/groups"
          className="mt-5 inline-block font-bold text-primary-ink underline"
        >
          Сбросить фильтры
        </Link>
      </div>
    );
  return (
    <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
      {groups.map((g) => (
        <GroupCard key={g.id} group={g} />
      ))}
    </div>
  );
}
export function Pagination({
  page,
  pages,
  href,
}: {
  page: number;
  pages: number;
  href: (page: number) => string;
}) {
  if (pages <= 1) return null;
  return (
    <nav
      aria-label="Страницы каталога"
      className="mt-8 flex flex-wrap items-center justify-center gap-4"
    >
      {page > 1 && (
        <Button asChild variant="outline">
          <Link href={href(page - 1)} rel="prev">
            ← Назад
          </Link>
        </Button>
      )}
      <span className="text-sm" aria-current="page">
        Страница {page} из {pages}
      </span>
      {page < pages && (
        <Button asChild variant="outline">
          <Link href={href(page + 1)} rel="next">
            Далее →
          </Link>
        </Button>
      )}
    </nav>
  );
}
export function Breadcrumbs({
  items,
}: {
  items: { label: string; href?: string }[];
}) {
  return (
    <nav
      aria-label="Хлебные крошки"
      className="py-5 text-sm font-semibold text-muted-foreground [&_a:hover]:text-primary"
    >
      <ol className="flex flex-wrap gap-2">
        <li>
          <Link href="/">Главная</Link>
        </li>
        {items.map((item, i) => (
          <li key={i}>
            <span aria-hidden className="mr-2">
              /
            </span>
            {item.href ? (
              <Link href={item.href}>{item.label}</Link>
            ) : (
              <span aria-current="page">{item.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

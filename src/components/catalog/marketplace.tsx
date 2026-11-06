import { TeacherBadge } from "@/components/reviews/badge";
import Link from "next/link";
import {
  BookOpen,
  ArrowUpRight,
  MapPin,
  Clock3,
  Users,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { appConfig } from "@/lib/config";
import { demoAllowed, type PublicGroup } from "@/modules/catalog/service";
import { priceText, scheduleText } from "@/modules/catalog/presentation";
export function Marketplace({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b py-5">
        <Link
          href="/"
          className="flex items-center gap-2 text-2xl font-bold tracking-tight"
          aria-label={`${appConfig.brandName} — главная`}
        >
          <span className="rounded-xl bg-primary p-2 text-white">
            <BookOpen size={22} aria-hidden />
          </span>
          {appConfig.brandName}
        </Link>
        <nav
          aria-label="Главное меню"
          className="flex flex-wrap items-center gap-4 text-sm font-medium"
        >
          <Link href="/groups">Каталог занятий</Link>
          <Link href="/account">Личный кабинет</Link>
          <Button asChild variant="outline">
            <Link href="/login">
              Войти <ArrowUpRight aria-hidden />
            </Link>
          </Button>
        </nav>
      </header>
      {demoAllowed() && (
        <aside className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          Демонстрационный режим. Карточки с отметкой «Демо» — синтетические
          примеры, запись недоступна.
        </aside>
      )}
      <main id="main" className="min-h-[65vh]">
        {children}
      </main>
      <footer className="mt-16 flex flex-wrap justify-between gap-5 border-t py-8 text-sm text-muted-foreground">
        <div>
          <p className="font-semibold text-foreground">{appConfig.brandName}</p>
          <p className="mt-2">Групповые занятия в Казахстане</p>
        </div>
        <nav
          aria-label="Дополнительные ссылки"
          className="flex flex-wrap gap-5"
        >
          <Link href="/groups">Найти занятия</Link>
          <Link href="/register">Преподавателям</Link>
          <Link href="/privacy">Конфиденциальность</Link>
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
      className="flex flex-col gap-2 rounded-2xl border bg-white p-2 shadow-sm sm:flex-row"
    >
      <label className="flex min-w-0 flex-1 items-center gap-3 px-3">
        <Search size={21} className="shrink-0 text-primary" aria-hidden />
        <span className="sr-only">Предмет или название занятия</span>
        <input
          name="q"
          maxLength={120}
          placeholder="Предмет или навык…"
          className="min-w-0 flex-1 bg-transparent py-3 text-sm focus-visible:outline-2 focus-visible:outline-ring"
        />
      </label>
      <Button size="lg" type="submit">
        Найти занятия <ArrowUpRight aria-hidden />
      </Button>
    </form>
  );
}
export function GroupCard({ group: g }: { group: PublicGroup }) {
  return (
    <article className="flex h-full flex-col rounded-2xl border bg-white p-5 transition-shadow hover:shadow-md sm:p-6">
      <div className="mb-5 flex flex-wrap gap-2 text-xs font-semibold">
        <span className="rounded-full bg-[#e5f2ee] px-3 py-1.5 text-primary">
          {g.subjectName}
        </span>
        <span className="rounded-full bg-muted px-3 py-1.5">
          {g.format === "ONLINE" ? "Онлайн" : "Офлайн"}
        </span>
        {g.isDemo && (
          <span className="rounded-full bg-amber-100 px-3 py-1.5 text-amber-950">
            Демо
          </span>
        )}
      </div>
      <p className="mb-2 text-xs text-muted-foreground">
        {[g.levelName, g.examName].filter(Boolean).join(" · ") ||
          "Открытый уровень"}
      </p>
      <h3 className="text-xl leading-snug font-semibold">
        <Link className="hover:text-primary" href={`/groups/${g.slug}`}>
          {g.title}
        </Link>
      </h3>
      <p className="mt-3 text-sm text-muted-foreground">
        Преподаватель:{" "}
        <Link
          href={`/teachers/${g.teacherSlug}`}
          className="underline underline-offset-4"
        >
          {g.teacherName}
        </Link>
      </p>
      <TeacherBadge group={g} />
      <dl className="mt-5 space-y-3 text-sm">
        <div className="flex gap-2">
          <MapPin size={17} className="shrink-0 text-primary" aria-hidden />
          <dt className="sr-only">Место и язык</dt>
          <dd>
            {g.cityName || "Из любого города"} · {g.teachingLanguage}
          </dd>
        </div>
        <div className="flex gap-2">
          <Clock3 size={17} className="shrink-0 text-primary" aria-hidden />
          <dt className="sr-only">Расписание</dt>
          <dd>
            {scheduleText(g.schedule)}
            <span className="block text-xs">
              Занятий в неделю: {g.schedule.length} · длительность:{" "}
              {[
                ...new Set(g.schedule.map((s) => s.endMinute - s.startMinute)),
              ].join(" / ")}{" "}
              мин.
            </span>
            <span className="block text-xs text-muted-foreground">
              {g.timezone}
            </span>
          </dd>
        </div>
        <div className="flex gap-2">
          <Users size={17} className="shrink-0 text-primary" aria-hidden />
          <dt className="sr-only">Свободные места</dt>
          <dd>
            {g.availableSeats > 0
              ? `Свободно ${g.availableSeats} из ${g.capacity} мест`
              : "Свободных мест пока нет"}
          </dd>
        </div>
      </dl>
      <div className="mt-6 flex flex-wrap items-end justify-between gap-3 border-t pt-5">
        <p className="text-xl font-bold">
          {g.lessonPriceTiyn && (
            <span className="block text-sm">
              {priceText(g.lessonPriceTiyn)} за занятие
            </span>
          )}
          {priceText(g.monthlyPriceTiyn)}
          <span className="ml-1 text-xs font-normal text-muted-foreground">
            / месяц
          </span>
        </p>
        <Link
          href={`/groups/${g.slug}`}
          className="inline-flex items-center gap-1 text-sm font-semibold text-primary"
        >
          Подробнее <ArrowUpRight size={16} aria-hidden />
        </Link>
      </div>
    </article>
  );
}
export function GroupGrid({ groups }: { groups: PublicGroup[] }) {
  if (!groups.length)
    return (
      <div className="rounded-2xl border border-dashed bg-white p-10 text-center">
        <BookOpen className="mx-auto mb-4 text-primary" size={32} aria-hidden />
        <h2 className="text-xl font-semibold">Пока нет подходящих занятий</h2>
        <p className="mx-auto mt-3 max-w-md text-muted-foreground">
          Попробуйте изменить условия поиска. Здесь появятся группы после
          публикации и проверки.
        </p>
        <Link
          href="/groups"
          className="mt-5 inline-block text-primary underline"
        >
          Сбросить фильтры
        </Link>
      </div>
    );
  return (
    <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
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
      className="py-6 text-sm text-muted-foreground"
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

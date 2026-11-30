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
import { publicMetadata } from "@/modules/catalog/seo";
import {
  priceText,
  scheduleText,
  dateText,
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
  );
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
                ["Часовой пояс", g.timezone],
                ["Начало", dateText(g.startDate)],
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
        </article>
        <aside
          aria-label="Стоимость и запись"
          className="rounded-[2rem] bg-card p-6 shadow-md lg:sticky lg:top-6"
        >
          <p className="text-sm text-muted-foreground">Стоимость в месяц</p>
          <p className="mt-1 text-4xl font-black">
            {priceText(g.monthlyPriceTiyn)}
          </p>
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
              <Button asChild size="lg" className="w-full">
                <Link href={`/groups/${g.slug}/apply`}>
                  Оставить заявку без регистрации
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="w-full">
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
    </Marketplace>
  );
}

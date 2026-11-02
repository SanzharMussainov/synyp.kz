import Link from "next/link";
import { ArrowUpRight, BookOpen, Globe2, Sparkles } from "lucide-react";
import {
  Marketplace,
  SearchForm,
  GroupGrid,
} from "@/components/catalog/marketplace";
import { Button } from "@/components/ui/button";
import {
  catalog,
  popularCategories,
  seoTaxonomies,
} from "@/modules/catalog/service";
import { publicMetadata } from "@/modules/catalog/seo";
export const dynamic = "force-dynamic";
export const generateMetadata = () =>
  publicMetadata(
    "Групповые занятия в Казахстане",
    "Найдите групповые занятия онлайн и в вашем городе: предметы, языки, экзамены и новые навыки. Сравните расписание, стоимость и преподавателей.",
    "/",
  );
export default async function Home() {
  const [result, categories, taxonomy] = await Promise.all([
    catalog(),
    popularCategories(),
    seoTaxonomies(),
  ]);
  return (
    <Marketplace>
      <section className="grid items-center gap-10 py-12 lg:grid-cols-[1.4fr_1fr] lg:py-20">
        <div>
          <p className="mb-6 inline-flex items-center gap-2 rounded-full border bg-white px-3 py-2 text-xs font-semibold text-primary">
            <span className="size-2 rounded-full bg-primary" />
            Онлайн и в городах Казахстана
          </p>
          <h1 className="max-w-2xl text-4xl leading-[1.08] font-bold tracking-tight sm:text-6xl">
            Новые знания.
            <br />
            <span className="text-primary">В хорошей компании.</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
            Найдите свою группу: от школьных предметов и подготовки к экзаменам
            до языков и новых навыков.
          </p>
          <div className="mt-8">
            <SearchForm />
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            Выбирайте по расписанию, языку и бюджету.
          </p>
        </div>
        <div
          aria-hidden
          className="relative hidden h-[360px] overflow-hidden rounded-[2rem] bg-[#e0eee7] p-8 lg:block"
        >
          <div className="absolute -right-12 -top-12 size-64 rounded-full border-[40px] border-white/40" />
          <div className="relative rotate-[-6deg] rounded-2xl bg-[#fbf5db] p-6 shadow-sm">
            <BookOpen size={36} strokeWidth={1.4} />
            <p className="mt-8 text-3xl font-bold">
              Учиться.
              <br />
              Пробовать.
              <br />
              Расти.
            </p>
          </div>
          <div className="absolute right-5 bottom-8 rotate-[6deg] rounded-2xl bg-primary px-6 py-5 text-white shadow-lg">
            <Globe2 size={30} />
            <p className="mt-4 text-lg font-medium">
              Вместе интереснее <Sparkles className="ml-2 inline" size={18} />
            </p>
          </div>
        </div>
      </section>
      {categories.length > 0 && (
        <section className="pb-14">
          <h2 className="mb-5 text-2xl font-semibold tracking-tight">
            Популярные направления
          </h2>
          <p className="mb-4 text-sm text-muted-foreground">
            По числу опубликованных групп в каталоге.
          </p>
          <div className="flex flex-wrap gap-3">
            {categories.map((c) => (
              <Link
                href={`/groups?category=${encodeURIComponent(c.slug)}`}
                key={c.slug}
                className="flex items-center gap-5 rounded-xl border bg-white px-5 py-4 font-medium hover:border-primary"
              >
                {c.name}
                <ArrowUpRight size={18} className="text-primary" aria-hidden />
              </Link>
            ))}
          </div>
        </section>
      )}
      <section className="pb-16">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-primary">
              Найдите своё направление
            </p>
            <h2 className="text-3xl font-semibold tracking-tight">
              Новые группы
            </h2>
          </div>
          <Link
            href="/groups"
            className="inline-flex items-center gap-2 text-sm font-semibold text-primary"
          >
            Весь каталог <ArrowUpRight size={18} aria-hidden />
          </Link>
        </div>
        <GroupGrid groups={result.groups} />
      </section>
      <section className="rounded-3xl bg-[#e9f1ec] p-7 sm:p-10">
        <h2 className="text-3xl font-semibold tracking-tight">
          От интереса — к занятиям
        </h2>
        <div className="mt-8 grid gap-8 md:grid-cols-3">
          {[
            [
              "01",
              "Найдите свою группу",
              "Сравните предметы, формат, расписание и стоимость.",
            ],
            [
              "02",
              "Познакомьтесь с преподавателем",
              "Изучите публичный профиль и программу занятий.",
            ],
            [
              "03",
              "Отправьте заявку",
              "После одобрения преподавателя вам откроются контакты для связи.",
            ],
          ].map(([number, title, text]) => (
            <div key={number}>
              <span className="text-sm font-bold text-primary">{number}</span>
              <h3 className="mt-3 text-lg font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {text}
              </p>
            </div>
          ))}
        </div>
      </section>
      {taxonomy.length > 0 && (
        <section className="mt-10">
          <h2 className="text-2xl font-semibold">По предметам и городам</h2>
          <div className="mt-5 flex flex-wrap gap-3">
            {taxonomy.map((item) => (
              <Link
                className="rounded-xl border bg-white px-4 py-3 text-sm text-primary"
                key={item.kind + item.slug}
                href={`/${item.kind === "subject" ? "subjects" : "cities"}/${item.slug}`}
              >
                {item.name} →
              </Link>
            ))}
          </div>
        </section>
      )}
      <section className="mt-8 grid gap-5 md:grid-cols-2">
        <div className="rounded-2xl border bg-white p-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">
            Родителям
          </p>
          <h2 className="mt-3 text-2xl font-semibold">
            Занятия, которые подходят вам
          </h2>
          <p className="my-4 text-muted-foreground">
            Выберите удобное время и формат. Персональные данные детей для
            поиска не нужны.
          </p>
          <Button asChild>
            <Link href="/groups">
              Найти занятия <ArrowUpRight aria-hidden />
            </Link>
          </Button>
        </div>
        <div className="rounded-2xl bg-[#153d3b] p-8 text-white">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#b8dfce]">
            Преподавателям
          </p>
          <h2 className="mt-3 text-2xl font-semibold">
            Делитесь тем, что знаете
          </h2>
          <p className="my-4 text-[#d0e0da]">
            Создайте аккаунт преподавателя, подготовьте группу и отправьте её на
            проверку.
          </p>
          <Button asChild variant="outline" className="bg-white text-primary">
            <Link href="/register">
              Стать преподавателем <ArrowUpRight aria-hidden />
            </Link>
          </Button>
        </div>
      </section>
    </Marketplace>
  );
}

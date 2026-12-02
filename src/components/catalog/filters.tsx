import { Button } from "@/components/ui/button";
import Link from "next/link";
import type { CatalogFilters } from "@/modules/catalog/filters";
import type { facets, Option } from "@/modules/catalog/service";
const input =
  "mt-1 w-full rounded-xl border bg-card px-3 py-2.5 text-sm font-normal focus-visible:outline-2 focus-visible:outline-ring";
export function Filters({
  filters: f,
  options: o,
}: {
  filters: CatalogFilters;
  options: Awaited<ReturnType<typeof facets>>;
}) {
  const select = (
    name: keyof CatalogFilters,
    label: string,
    options: Option[],
  ) => (
    <label className="text-xs font-bold" key={name}>
      {label}
      <select name={name} defaultValue={String(f[name])} className={input}>
        <option value="">Любой вариант</option>
        {options.map((v) => (
          <option key={v.slug} value={v.slug}>
            {v.name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <details
      className="mb-8 rounded-[2rem] bg-card p-5 shadow-soft sm:p-6"
      open={f.invalid}
    >
      <summary className="cursor-pointer text-lg font-black">
        Поиск и фильтры{" "}
        <span className="ml-2 text-xs font-normal text-muted-foreground">
          свернуть / развернуть
        </span>
      </summary>
      <form action="/groups" method="get" className="mt-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs font-bold sm:col-span-2">
            Поиск
            <input
              name="q"
              defaultValue={f.q}
              maxLength={120}
              className={input}
              placeholder="Предмет, тема или преподаватель"
            />
          </label>
          {select("category", "Направление", o.categories)}
          {select("subject", "Предмет", o.subjects)}
          {select("level", "Класс или уровень", o.levels)}
          {select("exam", "Экзамен", o.exams)}
          {select("format", "Формат", [
            { slug: "ONLINE", name: "Онлайн" },
            { slug: "OFFLINE", name: "Офлайн" },
          ])}
          {select("city", "Город (офлайн)", o.cities)}
          {select("language", "Язык преподавания", o.languages)}
          {select(
            "weekday",
            "День недели",
            [
              "Понедельник",
              "Вторник",
              "Среда",
              "Четверг",
              "Пятница",
              "Суббота",
              "Воскресенье",
            ]
              .map((name, i) => ({ slug: String(i + 1), name }))
              .concat({ slug: "weekend", name: "Выходные (сб или вс)" }),
          )}
          {select("time", "Время начала (местное)", [
            { slug: "morning", name: "До 12:00" },
            { slug: "afternoon", name: "12:00–17:59" },
            { slug: "evening", name: "С 18:00" },
          ])}
          <div className="grid grid-cols-2 gap-2">
            {(["minPrice", "maxPrice"] as const).map((name, i) => (
              <label key={name} className="text-xs font-bold">
                {i ? "Цена до, ₸/мес." : "Цена от, ₸/мес."}
                <input
                  className={input}
                  name={name}
                  defaultValue={f[name]}
                  inputMode="decimal"
                  maxLength={12}
                  placeholder={i ? "Любая" : "0"}
                />
              </label>
            ))}
          </div>
          <label className="text-xs font-bold">
            Сортировка
            <select name="sort" defaultValue={f.sort} className={input}>
              <option value="latest">Сначала новые</option>
              <option value="price-asc">Сначала дешевле</option>
              <option value="price-desc">Сначала дороже</option>
              <option value="start">По дате начала</option>
            </select>
          </label>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-5">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="seats"
              value="1"
              defaultChecked={f.seats}
              className="size-4 accent-primary"
            />
            Только со свободными местами
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="trial"
              value="1"
              defaultChecked={f.trial}
              className="size-4 accent-primary"
            />
            Первое занятие бесплатно
          </label>
          <Button type="submit">Показать занятия</Button>
          <Link
            href="/groups"
            className="text-sm font-bold text-primary-hover underline"
          >
            Сбросить
          </Link>
        </div>
      </form>
    </details>
  );
}

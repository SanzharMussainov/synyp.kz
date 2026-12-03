import { Button } from "@/components/ui/button";
import Link from "next/link";
import { getI18n } from "@/i18n/server";
import type { CatalogFilters } from "@/modules/catalog/filters";
import type { facets, Option } from "@/modules/catalog/service";
const input =
  "mt-1 w-full rounded-xl border bg-card px-3 py-2.5 text-sm font-normal focus-visible:outline-2 focus-visible:outline-ring";
export async function Filters({
  filters: f,
  options: o,
}: {
  filters: CatalogFilters;
  options: Awaited<ReturnType<typeof facets>>;
}) {
  const { t, lp } = await getI18n();
  // Названия из справочников — на языке страницы; значения (slug) те же.
  const named = (options: Option[]) =>
    options.map((v) => ({ ...v, name: t(v.name) }));
  const select = (
    name: keyof CatalogFilters,
    label: string,
    options: Option[],
  ) => (
    <label className="text-xs font-bold" key={name}>
      {label}
      <select name={name} defaultValue={String(f[name])} className={input}>
        <option value="">{t("Любой вариант")}</option>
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
      className="motion-details mb-8 rounded-[2rem] bg-card p-5 shadow-soft sm:p-6"
      open={f.invalid}
    >
      <summary className="motion-summary cursor-pointer text-lg font-black">
        <span>
          {t("Поиск и фильтры")}{" "}
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            {t("свернуть / развернуть")}
          </span>
        </span>
      </summary>
      <form action={lp("/groups")} method="get" className="mt-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs font-bold sm:col-span-2">
            {t("Поиск")}
            <input
              name="q"
              defaultValue={f.q}
              maxLength={120}
              className={input}
              placeholder={t("Предмет, тема или преподаватель")}
            />
          </label>
          {select("category", t("Направление"), named(o.categories))}
          {select("subject", t("Предмет"), named(o.subjects))}
          {select("level", t("Класс или уровень"), named(o.levels))}
          {select("exam", t("Экзамен"), named(o.exams))}
          {select("format", t("Формат"), [
            { slug: "ONLINE", name: t("Онлайн") },
            { slug: "OFFLINE", name: t("Офлайн") },
          ])}
          {select("city", t("Город (офлайн)"), named(o.cities))}
          {select("language", t("Язык преподавания"), named(o.languages))}
          {select(
            "weekday",
            t("День недели"),
            [
              t("Понедельник"),
              t("Вторник"),
              t("Среда"),
              t("Четверг"),
              t("Пятница"),
              t("Суббота"),
              t("Воскресенье"),
            ]
              .map((name, i) => ({ slug: String(i + 1), name }))
              .concat({ slug: "weekend", name: t("Выходные (сб или вс)") }),
          )}
          {select("time", t("Время начала (местное)"), [
            { slug: "morning", name: t("До 12:00") },
            { slug: "afternoon", name: "12:00–17:59" },
            { slug: "evening", name: t("С 18:00") },
          ])}
          <div className="grid grid-cols-2 gap-2">
            {(["minPrice", "maxPrice"] as const).map((name, i) => (
              <label key={name} className="text-xs font-bold">
                {i ? t("Цена до, ₸/мес.") : t("Цена от, ₸/мес.")}
                <input
                  className={input}
                  name={name}
                  defaultValue={f[name]}
                  inputMode="decimal"
                  maxLength={12}
                  placeholder={i ? t("Любая") : "0"}
                />
              </label>
            ))}
          </div>
          <label className="text-xs font-bold">
            {t("Сортировка")}
            <select name="sort" defaultValue={f.sort} className={input}>
              <option value="latest">{t("Сначала новые")}</option>
              <option value="price-asc">{t("Сначала дешевле")}</option>
              <option value="price-desc">{t("Сначала дороже")}</option>
              <option value="start">{t("По дате начала")}</option>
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
            {t("Только со свободными местами")}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="trial"
              value="1"
              defaultChecked={f.trial}
              className="size-4 accent-primary"
            />
            {t("Первое занятие бесплатно")}
          </label>
          <Button type="submit">{t("Показать занятия")}</Button>
          <Link
            href={lp("/groups")}
            className="text-sm font-bold text-primary-hover underline"
          >
            {t("Сбросить")}
          </Link>
        </div>
      </form>
    </details>
  );
}

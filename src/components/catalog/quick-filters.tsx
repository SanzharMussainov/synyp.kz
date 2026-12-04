import Link from "next/link";
import { msg, type Vars } from "@/i18n/core";
import { getI18n } from "@/i18n/server";
import { filterUrl, type CatalogFilters } from "@/modules/catalog/filters";

type Chip = {
  /** Ключ перевода (msg); переменные подписи — в vars. */
  label: string;
  vars?: Vars;
  active: (f: CatalogFilters) => boolean;
  toggle: (f: CatalogFilters) => Partial<CatalogFilters>;
};
// Самые частые запросы родителей — одним нажатием, без раскрытия формы фильтров.
const chips: Chip[] = [
  {
    label: msg("Пробное бесплатно"),
    active: (f) => f.trial,
    toggle: (f) => ({ trial: !f.trial }),
  },
  {
    label: msg("Онлайн"),
    active: (f) => f.format === "ONLINE",
    // У онлайн-групп нет города: выбранный город сбрасывается.
    toggle: (f) => ({
      format: f.format === "ONLINE" ? "" : "ONLINE",
      city: "",
    }),
  },
  ...(
    [
      [msg("Утром"), "morning"],
      [msg("Днём"), "afternoon"],
      [msg("Вечером"), "evening"],
    ] as const
  ).map(([label, time]) => ({
    label,
    active: (f: CatalogFilters) => f.time === time,
    toggle: (f: CatalogFilters): Partial<CatalogFilters> => ({
      time: f.time === time ? "" : time,
    }),
  })),
  {
    label: msg("По выходным"),
    active: (f) => f.weekday === "weekend",
    toggle: (f): Partial<CatalogFilters> => ({
      weekday: f.weekday === "weekend" ? "" : "weekend",
    }),
  },
  ...(["10000", "20000"] as const).map((max) => ({
    label: msg("До {sum} ₸"),
    vars: { sum: Number(max).toLocaleString("ru-RU") },
    active: (f: CatalogFilters) => f.maxPrice === max && !f.minPrice,
    // Снимает цену, только когда кнопка выделена; иначе ставит свой предел.
    toggle: (f: CatalogFilters) => ({
      maxPrice: f.maxPrice === max && !f.minPrice ? "" : max,
      minPrice: "",
    }),
  })),
];

export async function QuickFilters({ filters }: { filters: CatalogFilters }) {
  const { t, lp } = await getI18n();
  return (
    <nav
      aria-label={t("Быстрые фильтры")}
      className="mb-6 flex flex-wrap gap-2"
    >
      {chips.map((chip) => {
        const active = chip.active(filters);
        const label = t(chip.label, chip.vars);
        return (
          <Link
            key={label}
            href={lp(
              `/groups${filterUrl({ ...filters, ...chip.toggle(filters), page: 1 })}`,
            )}
            aria-current={active ? "true" : undefined}
            className={`motion-press rounded-full px-4 py-2 text-sm font-bold shadow-sm ${active ? "bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-muted"}`}
          >
            {label}
            {active && (
              <span className="sr-only">
                {" "}
                {t("— выбрано, нажмите, чтобы снять")}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

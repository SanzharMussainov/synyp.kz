import Link from "next/link";
import {
  filterUrl,
  tiyn,
  type CatalogFilters,
} from "@/modules/catalog/filters";
import { priceText } from "@/modules/catalog/presentation";

type Chip = {
  label: string;
  active: (f: CatalogFilters) => boolean;
  toggle: (f: CatalogFilters) => Partial<CatalogFilters>;
};
// Самые частые запросы родителей — одним нажатием, без раскрытия формы фильтров.
const chips: Chip[] = [
  {
    label: "Пробное бесплатно",
    active: (f) => f.trial,
    toggle: (f) => ({ trial: !f.trial }),
  },
  {
    label: "Онлайн",
    active: (f) => f.format === "ONLINE",
    // У онлайн-групп нет города: выбранный город сбрасывается.
    toggle: (f) => ({
      format: f.format === "ONLINE" ? "" : "ONLINE",
      city: "",
    }),
  },
  ...(
    [
      ["Утром", "morning"],
      ["Днём", "afternoon"],
      ["Вечером", "evening"],
    ] as const
  ).map(([label, time]) => ({
    label,
    active: (f: CatalogFilters) => f.time === time,
    toggle: (f: CatalogFilters): Partial<CatalogFilters> => ({
      time: f.time === time ? "" : time,
    }),
  })),
  {
    label: "По выходным",
    active: (f) => f.weekday === "weekend",
    toggle: (f): Partial<CatalogFilters> => ({
      weekday: f.weekday === "weekend" ? "" : "weekend",
    }),
  },
  ...(["10000", "20000"] as const).map((max) => ({
    label: `До ${priceText(tiyn(max)!)}`,
    active: (f: CatalogFilters) => f.maxPrice === max && !f.minPrice,
    // Снимает цену, только когда кнопка выделена; иначе ставит свой предел.
    toggle: (f: CatalogFilters) => ({
      maxPrice: f.maxPrice === max && !f.minPrice ? "" : max,
      minPrice: "",
    }),
  })),
];

export function QuickFilters({ filters }: { filters: CatalogFilters }) {
  return (
    <nav aria-label="Быстрые фильтры" className="mb-6 flex flex-wrap gap-2">
      {chips.map((chip) => {
        const active = chip.active(filters);
        return (
          <Link
            key={chip.label}
            href={`/groups${filterUrl({ ...filters, ...chip.toggle(filters), page: 1 })}`}
            aria-current={active ? "true" : undefined}
            className={`rounded-full px-4 py-2 text-sm font-bold shadow-sm ${active ? "bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-muted"}`}
          >
            {chip.label}
            {active && (
              <span className="sr-only"> — выбрано, нажмите, чтобы снять</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

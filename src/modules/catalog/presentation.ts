import type { Schedule } from "./service";
import type { Locale } from "@/i18n/paths";
export const weekdays = ["", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
// Сокращения дней недели по-казахски: дүйсенбі … жексенбі.
export const weekdaysKk = ["", "Дс", "Сс", "Ср", "Бс", "Жм", "Сб", "Жс"];
export function clockTime(minutes: number) {
  return `${Math.floor(minutes / 60)
    .toString()
    .padStart(2, "0")}:${(minutes % 60).toString().padStart(2, "0")}`;
}
export function scheduleText(schedule: Schedule[], locale: Locale = "ru") {
  const days = locale === "kk" ? weekdaysKk : weekdays;
  return (
    schedule
      .map(
        (slot) =>
          `${days[slot.weekday]} ${clockTime(slot.startMinute)}–${clockTime(slot.endMinute)}`,
      )
      .join(" · ") ||
    (locale === "kk" ? "Кесте нақтыланады" : "Расписание уточняется")
  );
}
// Часовые пояса групп (src/modules/teaching/validation.ts) — по городам, а не
// техническими именами. С 1 марта 2024 года во всём Казахстане UTC+5.
export const timezoneCities: Record<string, string> = {
  "Asia/Almaty": "Алматы",
  "Asia/Qyzylorda": "Кызылорда",
  "Asia/Aqtobe": "Актобе",
  "Asia/Aqtau": "Актау",
  "Asia/Atyrau": "Атырау",
  "Asia/Oral": "Уральск",
  "Asia/Qostanay": "Костанай",
};
export const timezoneCitiesKk: Record<string, string> = {
  "Asia/Almaty": "Алматы",
  "Asia/Qyzylorda": "Қызылорда",
  "Asia/Aqtobe": "Ақтөбе",
  "Asia/Aqtau": "Ақтау",
  "Asia/Atyrau": "Атырау",
  "Asia/Oral": "Орал",
  "Asia/Qostanay": "Қостанай",
};
/** «по времени Алматы» (казахский: «Алматы уақытымен») вместо Asia/Almaty. */
export function timezoneText(timezone: string, locale: Locale = "ru") {
  if (locale === "kk") {
    const city = timezoneCitiesKk[timezone];
    return city ? `${city} уақытымен` : timezone;
  }
  const city = timezoneCities[timezone];
  return city ? `по времени ${city}` : timezone;
}
/** Классы по порядку (1, 2, … 11), подготовка к школе — первой, остальное по алфавиту. */
export function levelOrder<T extends { name: string }>(levels: T[]) {
  const rank = (name: string) => {
    if (/^подготовка к школе$/i.test(name)) return [0, 0] as const;
    const grade = /^(\d{1,2})\s*класс$/i.exec(name);
    return grade ? ([1, Number(grade[1])] as const) : ([2, 0] as const);
  };
  return [...levels].sort((a, b) => {
    const [ga, na] = rank(a.name),
      [gb, nb] = rank(b.name);
    return ga - gb || na - nb || a.name.localeCompare(b.name, "ru");
  });
}
export function priceText(amount: bigint) {
  const cents = amount % 100n;
  return `${(amount / 100n).toLocaleString("ru-RU")}${cents ? `,${cents.toString().padStart(2, "0")}` : ""} ₸`;
}
const longDate = (date: Date, locale: Locale, timeZone: string) =>
  new Intl.DateTimeFormat(locale === "kk" ? "kk-KZ" : "ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone,
  }).format(date);
/** Календарная дата без времени (начало группы, дата занятия): хранится полуночью UTC. */
export function dateText(date: Date, locale: Locale = "ru") {
  return longDate(date, locale, "UTC");
}
/**
 * День, когда что-то произошло (заявка, запрос, отзыв), по времени Казахстана: по UTC
 * с полуночи до пяти утра показывался бы вчерашний день.
 */
export function momentText(date: Date, locale: Locale = "ru") {
  return longDate(date, locale, "Asia/Almaty");
}
/** То же коротко: 28.12.2026. */
export function shortMomentText(date: Date, locale: Locale = "ru") {
  return date.toLocaleDateString(locale === "kk" ? "kk-KZ" : "ru-RU", {
    timeZone: "Asia/Almaty",
  });
}
/** Цена для поля формы: 24000, а копейки — только если они есть (24000.50). */
export function priceInput(amount: bigint) {
  const cents = amount % 100n;
  return `${amount / 100n}${cents ? `.${cents.toString().padStart(2, "0")}` : ""}`;
}
/** Текст для чата при «Поделиться»: название, время, цена и пробное занятие. */
export function shareText(
  g: {
    title: string;
    schedule: Schedule[];
    timezone: string;
    monthlyPriceTiyn: bigint;
    trialLesson: boolean;
  },
  locale: Locale = "ru",
) {
  if (locale === "kk")
    return `${g.title} — ${scheduleText(g.schedule, "kk")} (${timezoneText(g.timezone, "kk")}), айына ${priceText(g.monthlyPriceTiyn)}.${g.trialLesson ? " Алғашқы сабақ тегін." : ""} Толық ақпарат пен жазылу — synyp.kz сайтында:`;
  return `${g.title} — ${scheduleText(g.schedule)} (${timezoneText(g.timezone)}), ${priceText(g.monthlyPriceTiyn)} в месяц.${g.trialLesson ? " Первое занятие бесплатно." : ""} Подробности и запись на synyp.kz:`;
}

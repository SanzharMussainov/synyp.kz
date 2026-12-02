import type { Schedule } from "./service";
export const weekdays = ["", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
export function clockTime(minutes: number) {
  return `${Math.floor(minutes / 60)
    .toString()
    .padStart(2, "0")}:${(minutes % 60).toString().padStart(2, "0")}`;
}
export function scheduleText(schedule: Schedule[]) {
  return (
    schedule
      .map(
        (slot) =>
          `${weekdays[slot.weekday]} ${clockTime(slot.startMinute)}–${clockTime(slot.endMinute)}`,
      )
      .join(" · ") || "Расписание уточняется"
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
/** «по времени Алматы» вместо Asia/Almaty. */
export function timezoneText(timezone: string) {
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
export function dateText(date: Date) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}
/** Текст для чата при «Поделиться»: название, время, цена и пробное занятие. */
export function shareText(g: {
  title: string;
  schedule: Schedule[];
  timezone: string;
  monthlyPriceTiyn: bigint;
  trialLesson: boolean;
}) {
  return `${g.title} — ${scheduleText(g.schedule)} (${timezoneText(g.timezone)}), ${priceText(g.monthlyPriceTiyn)} в месяц.${g.trialLesson ? " Первое занятие бесплатно." : ""} Подробности и запись на synyp.kz:`;
}

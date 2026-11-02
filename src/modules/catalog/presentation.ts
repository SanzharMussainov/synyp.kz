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

/** ISO local lesson dates are civil dates in the enrollment's agreed timezone. */
export function localLessonDate(instant: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const part = (name: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === name)!.value;
  return [part("year"), part("month"), part("day")].join("-");
}

function calendarDay(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw Error("Некорректная дата занятия.");
  const ms = Date.parse(value + "T00:00:00Z");
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value)
    throw Error("Несуществующая дата занятия.");
  return ms / 86400000;
}

export function commissionWeek(anchor: string) {
  const day = calendarDay(anchor);
  return {
    start: anchor,
    end: new Date((day + 6) * 86400000).toISOString().slice(0, 10),
  };
}

export type ReviewedLesson = {
  id: string;
  localDate: string;
  conducted: boolean;
  approvedPaidTiyn: bigint;
  approvedRefundTiyn: bigint;
};

/** Input is the reviewed ledger for ONE relationship. The persisted anchor survives refunds. */
export function weeklyLessonTarget(anchor: string, lessons: ReviewedLesson[]) {
  const week = commissionWeek(anchor);
  const seen = new Set<string>();
  let targetTiyn = 0n;
  for (const lesson of lessons) {
    calendarDay(lesson.localDate);
    if (seen.has(lesson.id)) throw Error("Повтор занятия в расчёте.");
    seen.add(lesson.id);
    if (
      lesson.approvedPaidTiyn < 0n ||
      lesson.approvedRefundTiyn < 0n ||
      lesson.approvedRefundTiyn > lesson.approvedPaidTiyn
    )
      throw Error("Недопустимая сумма возврата.");
    if (
      lesson.conducted &&
      lesson.localDate >= week.start &&
      lesson.localDate <= week.end
    )
      targetTiyn += lesson.approvedPaidTiyn - lesson.approvedRefundTiyn;
  }
  return targetTiyn;
}

import { describe, expect, it } from "vitest";
import {
  commissionWeek,
  localLessonDate,
  weeklyLessonTarget,
} from "../src/modules/finance/weekly-calculation";
const lesson = (
  day: number,
  paid = 300000n,
  refund = 0n,
  conducted = true,
) => ({
  id: String(day),
  localDate: "2026-11-" + String(day).padStart(2, "0"),
  conducted,
  approvedPaidTiyn: paid,
  approvedRefundTiyn: refund,
});
describe("ONE_WEEK_LESSON_VALUE — расчёт одной связи", () => {
  it.each([1, 2, 3, 4])("суммирует %i оплаченных занятий", (n) => {
    expect(
      weeklyLessonTarget(
        "2026-11-10",
        Array.from({ length: n }, (_, i) => lesson(10 + i)),
      ),
    ).toBe(BigInt(n) * 300000n);
  });
  it("использует фактические разные цены, пропускает отмену и неоплаченное занятие", () => {
    expect(
      weeklyLessonTarget("2026-11-10", [
        lesson(10),
        lesson(11, 123456n),
        lesson(12, 0n),
        lesson(13, 300000n, 0n, false),
      ]),
    ).toBe(423456n);
  });
  it("учитывает позднюю оплату до седьмой календарной даты, исключает восьмую", () => {
    expect(
      weeklyLessonTarget("2026-11-10", [lesson(10), lesson(16), lesson(17)]),
    ).toBe(600000n);
  });
  it("возврат 1500 тенге даёт корректировку минус 1500 тенге", () => {
    const target = weeklyLessonTarget("2026-11-10", [
      lesson(10),
      lesson(12),
      lesson(14, 300000n, 150000n),
    ]);
    expect(target).toBe(750000n);
    expect(target - 900000n).toBe(-150000n);
  });
  it("полный возврат не открывает следующую неделю", () => {
    expect(
      weeklyLessonTarget("2026-11-10", [
        lesson(10, 300000n, 300000n),
        lesson(17),
      ]),
    ).toBe(0n);
  });
  it("учитывает часовой пояс группы и переход года", () => {
    expect(
      localLessonDate(new Date("2026-12-31T19:00:00Z"), "Asia/Almaty"),
    ).toBe("2027-01-01");
    expect(commissionWeek("2026-12-28").end).toBe("2027-01-03");
  });
  it("отклоняет дубликаты, перепревышение возврата и невозможную дату", () => {
    expect(() =>
      weeklyLessonTarget("2026-11-10", [lesson(10), lesson(10)]),
    ).toThrow();
    expect(() =>
      weeklyLessonTarget("2026-11-10", [lesson(10, 1n, 2n)]),
    ).toThrow();
    expect(() => commissionWeek("2026-02-29")).toThrow();
  });
});

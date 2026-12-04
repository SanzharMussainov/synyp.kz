// Подписи карточки группы и текст «Поделиться» на русском и казахском
// (src/modules/catalog/presentation.ts). Без базы данных.
import { expect, it } from "vitest";
import {
  clockTime,
  priceText,
  scheduleText,
  shareText,
  timezoneText,
} from "@/modules/catalog/presentation";

const schedule = [
  { weekday: 1, startMinute: 540, endMinute: 600 },
  { weekday: 7, startMinute: 1145, endMinute: 1230 },
];

it("PRES-01 время, расписание и пустое расписание на обоих языках", () => {
  expect([0, 5, 545, 1439].map(clockTime)).toEqual([
    "00:00",
    "00:05",
    "09:05",
    "23:59",
  ]);
  expect(scheduleText(schedule)).toBe("Пн 09:00–10:00 · Вс 19:05–20:30");
  expect(scheduleText(schedule, "kk")).toBe("Дс 09:00–10:00 · Жс 19:05–20:30");
  expect(scheduleText([])).toBe("Расписание уточняется");
  expect(scheduleText([], "kk")).toBe("Кесте нақтыланады");
});

it("PRES-02 часовой пояс городом; неизвестный пояс показывается как есть", () => {
  expect(timezoneText("Asia/Oral")).toBe("по времени Уральск");
  expect(timezoneText("Asia/Oral", "kk")).toBe("Орал уақытымен");
  expect(timezoneText("Europe/Moscow")).toBe("Europe/Moscow");
  expect(timezoneText("Europe/Moscow", "kk")).toBe("Europe/Moscow");
});

it("PRES-03 цена в тенге из тиынов без потери копеек", () => {
  const plain = (text: string) => text.replace(/\s/g, " ");
  expect(plain(priceText(1500000n))).toBe("15 000 ₸");
  expect(plain(priceText(1500005n))).toBe("15 000,05 ₸");
  expect(plain(priceText(99n))).toBe("0,99 ₸");
  // Больше Number.MAX_SAFE_INTEGER тиынов: bigint, без округления.
  expect(plain(priceText(900719925474099312n))).toBe(
    "9 007 199 254 740 993,12 ₸",
  );
});

it("PRES-04 «Поделиться»: название, время, пояс, цена и бесплатное первое занятие", () => {
  const g = {
    title: "Математика: практика",
    schedule,
    timezone: "Asia/Almaty",
    monthlyPriceTiyn: 2000000n,
    trialLesson: true,
  };
  const ru = shareText(g).replace(/\s/g, " ");
  expect(ru).toBe(
    "Математика: практика — Пн 09:00–10:00 · Вс 19:05–20:30 (по времени Алматы), 20 000 ₸ в месяц. Первое занятие бесплатно. Подробности и запись на synyp.kz:",
  );
  const kk = shareText({ ...g, trialLesson: false }, "kk").replace(/\s/g, " ");
  expect(kk).toBe(
    "Математика: практика — Дс 09:00–10:00 · Жс 19:05–20:30 (Алматы уақытымен), айына 20 000 ₸. Толық ақпарат пен жазылу — synyp.kz сайтында:",
  );
  expect(shareText({ ...g, trialLesson: false })).not.toContain("бесплатно");
});

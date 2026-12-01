import { describe, expect, it } from "vitest";
import {
  levelOrder,
  timezoneCities,
  timezoneText,
} from "@/modules/catalog/presentation";

describe("подписи каталога", () => {
  it("классы идут по порядку, подготовка к школе первой, остальное по алфавиту", () => {
    const names = [
      "10 класс",
      "11 класс",
      "1 класс",
      "2 класс",
      "9 класс",
      "Взрослые",
      "Начинающий",
      "Подготовка к школе",
      "Студенты",
    ];
    expect(
      levelOrder(names.map((name) => ({ name }))).map((l) => l.name),
    ).toEqual([
      "Подготовка к школе",
      "1 класс",
      "2 класс",
      "9 класс",
      "10 класс",
      "11 класс",
      "Взрослые",
      "Начинающий",
      "Студенты",
    ]);
  });
  it("часовой пояс показан городом, неизвестный — как есть", () => {
    expect(timezoneText("Asia/Almaty")).toBe("по времени Алматы");
    expect(timezoneText("Asia/Oral")).toBe("по времени Уральск");
    expect(timezoneText("Europe/Moscow")).toBe("Europe/Moscow");
  });
  it("каждый допустимый часовой пояс группы имеет город", async () => {
    const { groupSchema } = await import("@/modules/teaching/validation");
    const zones = (
      groupSchema as unknown as {
        shape?: { timezone?: { options?: string[] } };
      }
    ).shape?.timezone?.options;
    if (zones)
      for (const zone of zones) expect(timezoneCities[zone]).toBeTruthy();
    expect(Object.keys(timezoneCities)).toHaveLength(7);
  });
});

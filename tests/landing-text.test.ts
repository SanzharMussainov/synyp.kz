import { describe, expect, it } from "vitest";
import {
  audience,
  landingFaq,
  landingIntro,
  landingTitle,
  plural,
  snippet,
} from "@/modules/catalog/landing-text";
import { quietHours } from "@/modules/applications/reminders";
import { i18n } from "@/i18n/locale";
import type { LandingFacts } from "@/modules/catalog/service";

const facts: LandingFacts = {
  total: 5,
  online: 3,
  offline: 2,
  trial: 1,
  minPrice: 1000000n,
  maxPrice: 2500000n,
  languages: ["Казахский", "Русский", "English"],
  levels: ["5 класс", "Взрослые"],
  nextStart: new Date("2027-01-15T00:00:00Z"),
  related: [{ slug: "almaty", name: "Алматы", total: 2 }],
  onlineElsewhere: 3,
};
// Цены пишутся с неразрывным пробелом.
const plain = (text: string) => text.split(String.fromCharCode(160)).join(" ");

describe("тексты страниц для поиска", () => {
  it("склоняет числа", () => {
    expect(
      [1, 2, 5, 11, 21, 22, 112].map((n) =>
        plural(n, ["группа", "группы", "групп"]),
      ),
    ).toEqual([
      "1 группа",
      "2 группы",
      "5 групп",
      "11 групп",
      "21 группа",
      "22 группы",
      "112 групп",
    ]);
  });
  it("аудитория по уровням", () => {
    expect(audience(["5 класс", "Взрослые"])).toBe("для детей и взрослых");
    expect(audience(["1 класс", "Подготовка к школе"])).toBe("для детей");
    expect(audience(["Подготовка к школе"])).toBe("для дошкольников");
    expect(audience(["9 класс"])).toBe("для школьников");
    expect(audience(["Студенты"])).toBe("для взрослых");
    expect(audience(["Начинающий"])).toBe("");
  });
  it("вступление и заголовок собираются из фактов", () => {
    const names = { subject: "Английский язык" };
    expect(landingTitle(names, facts)).toBe(
      "Английский язык: групповые занятия для детей и взрослых",
    );
    const intro = plain(landingIntro(names, facts));
    expect(intro).toContain(
      "На synyp.kz 5 групп по направлению «Английский язык»: 3 онлайн и 2 очно.",
    );
    expect(intro).toContain("от 10 000 ₸ до 25 000 ₸ в месяц");
    expect(intro).toContain("В 1 группе первое занятие бесплатно.");
    expect(intro).toContain("Очные занятия есть в городах: Алматы.");
    // Названия языков-прилагательных — строчными, остальные как есть.
    expect(intro).toContain("Язык занятий: казахский, русский, English.");
    expect(
      landingTitle({ subject: "Английский язык", city: "Алматы" }, facts),
    ).toBe(
      "Английский язык в городе Алматы: групповые занятия для детей и взрослых",
    );
  });
  it("одна группа: согласование и формат", () => {
    const one = { ...facts, total: 1, online: 0, offline: 1 };
    expect(
      plain(landingIntro({ subject: "Шахматы", city: "Алматы" }, one)),
    ).toContain(
      "На synyp.kz 1 группа по направлению «Шахматы» в городе Алматы — очные занятия.",
    );
    const online = landingFaq(
      { subject: "Шахматы", city: "Алматы" },
      { ...one, onlineElsewhere: 1 },
    ).find((q) => q.question === "Можно ли заниматься онлайн?")!;
    expect(online.answer).toBe(
      "Да: по направлению «Шахматы» 1 группа проходит онлайн — заниматься можно из любого города.",
    );
  });
  it("вопросы-ответы правдивы для страницы города", () => {
    const faq = landingFaq(
      { city: "Алматы" },
      { ...facts, trial: 0, onlineElsewhere: 0 },
    );
    expect(faq.map((q) => q.question)).toEqual([
      "Сколько стоят групповые занятия в городе Алматы?",
      "Можно ли заниматься онлайн?",
      "На каком языке проходят занятия?",
      "Как записаться в группу?",
    ]);
    expect(faq[1]!.answer).toBe("Сейчас онлайн-групп нет — только очные.");
  });
  it("описание для поиска обрезается по слову", () => {
    const text = "слово ".repeat(40);
    const cut = snippet(text);
    expect(cut.length).toBeLessThanOrEqual(155);
    expect(cut.endsWith("слово…")).toBe(true);
    expect(snippet("коротко")).toBe("коротко");
  });
});

describe("казахские тексты страниц для поиска", () => {
  const kk = i18n("kk");
  it("заголовки: названия из словаря, город — «қаласы»", () => {
    expect(landingTitle({ subject: "Английский язык" }, facts, kk)).toBe(
      "Ағылшын тілі: балалар мен ересектерге арналған топтық сабақтар",
    );
    expect(
      landingTitle({ subject: "Английский язык", city: "Алматы" }, facts, kk),
    ).toBe(
      "Ағылшын тілі, Алматы қаласы: балалар мен ересектерге арналған топтық сабақтар",
    );
    expect(landingTitle({ city: "Уральск" }, facts, kk)).toBe(
      "Орал қаласындағы топтық сабақтар",
    );
    expect(audience(["9 класс"], "kk")).toBe("мектеп оқушыларына арналған");
  });
  it("вступление: число без склонения, цены, языки, старт", () => {
    const intro = plain(
      landingIntro({ subject: "Английский язык" }, facts, kk),
    );
    expect(intro).toContain(
      "synyp.kz сайтында «Ағылшын тілі» бағыты бойынша 5 топ бар: 3 онлайн және 2 бетпе-бет.",
    );
    expect(intro).toContain("Бетпе-бет сабақтар мына қалаларда бар: Алматы.");
    expect(intro).toContain("Бағасы — айына 10 000 ₸ – 25 000 ₸.");
    expect(intro).toContain("Деңгейлер: 5-сынып, Ересектер.");
    expect(intro).toContain("Сабақ тілі: қазақ тілі, орыс тілі, English.");
    expect(intro).toContain("1 топта алғашқы сабақ тегін.");
    expect(intro).toContain("Ең жақын басталу күні — 2027 ж. 15 қаңтар.");
    // Ни одного русского слова-связки.
    expect(intro).not.toMatch(/ (в|на|и|для|от|до) |групп/);
  });
  it("вопросы-ответы на казахском", () => {
    const faq = landingFaq(
      { subject: "Шахматы", city: "Алматы" },
      { ...facts, total: 1, online: 0, offline: 1, onlineElsewhere: 0 },
      kk,
    );
    expect(faq[0]!.question).toBe(
      "Алматы қаласында «Шахмат» бағыты бойынша топтық сабақтар қанша тұрады?",
    );
    expect(faq[1]).toEqual({
      question: "Онлайн оқуға бола ма?",
      answer:
        "Қазір «Шахмат» бағыты бойынша онлайн топтар жоқ — тек бетпе-бет сабақтар.",
    });
    expect(faq.map((q) => q.question + q.answer).join(" ")).not.toMatch(
      / (в|на|и|для|от|до) |групп/,
    );
  });
});

describe("напоминания преподавателю", () => {
  it("ночью по Алматы (22:00–08:00) не отправляются", () => {
    // Алматы — UTC+5.
    expect(quietHours(new Date("2026-12-03T16:59:00Z"))).toBe(false); // 21:59
    expect(quietHours(new Date("2026-12-03T17:00:00Z"))).toBe(true); // 22:00
    expect(quietHours(new Date("2026-12-03T02:59:00Z"))).toBe(true); // 07:59
    expect(quietHours(new Date("2026-12-03T03:00:00Z"))).toBe(false); // 08:00
  });
});

it("дата старта не даёт двух точек подряд", () => {
  for (const locale of ["ru", "kk"] as const) {
    const text = landingIntro(
      { subject: "Английский язык" },
      facts,
      i18n(locale),
    );
    expect(text).toContain("2027");
    expect(text).not.toContain("..");
  }
});

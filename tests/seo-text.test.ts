// Тексты новых подборок без базы: «предмет онлайн» и подготовка к экзамену — общая, в
// городе и онлайн (src/modules/catalog/landing-text.ts). Существующие страницы проверяет
// tests/landing-text.test.ts.
import { describe, expect, it } from "vitest";
import {
  landingFaq,
  landingIntro,
  landingTitle,
} from "@/modules/catalog/landing-text";
import { i18n } from "@/i18n/locale";
import type { LandingFacts } from "@/modules/catalog/service";

const facts: LandingFacts = {
  total: 4,
  online: 4,
  offline: 0,
  trial: 1,
  minPrice: 1500000n,
  maxPrice: 3000000n,
  languages: ["Казахский", "Русский"],
  levels: ["11 класс"],
  nextStart: null,
  related: [],
  onlineElsewhere: 4,
};
const offline: LandingFacts = {
  ...facts,
  online: 0,
  offline: 3,
  total: 3,
  onlineElsewhere: 2,
};
const kk = i18n("kk");

describe("тексты подборок онлайн и экзаменов", () => {
  it("у каждого вида страницы свой заголовок", () => {
    const titles = [
      landingTitle({ subject: "Английский язык", online: true }, facts),
      landingTitle({ exam: "ЕНТ" }, facts),
      landingTitle({ exam: "ЕНТ", online: true }, facts),
      landingTitle({ exam: "ЕНТ", city: "Астана" }, offline),
      landingTitle({ subject: "Английский язык" }, facts),
      landingTitle({ subject: "Английский язык", city: "Астана" }, offline),
    ];
    expect(titles).toEqual([
      "Английский язык онлайн: групповые занятия для школьников",
      "Подготовка к ЕНТ: групповые занятия для школьников",
      "Подготовка к ЕНТ онлайн: групповые занятия для школьников",
      "Подготовка к ЕНТ в городе Астана: групповые занятия для школьников",
      "Английский язык: групповые занятия для школьников",
      "Английский язык в городе Астана: групповые занятия для школьников",
    ]);
    expect([
      landingTitle({ subject: "Английский язык", online: true }, facts, kk),
      landingTitle({ exam: "ЕНТ" }, facts, kk),
      landingTitle({ exam: "ЕНТ", online: true }, facts, kk),
      landingTitle({ exam: "ЕНТ", city: "Астана" }, offline, kk),
    ]).toEqual([
      "Ағылшын тілі онлайн: мектеп оқушыларына арналған топтық сабақтар",
      "ҰБТ бойынша дайындық: мектеп оқушыларына арналған топтық сабақтар",
      "ҰБТ бойынша онлайн дайындық: мектеп оқушыларына арналған топтық сабақтар",
      "Астана қаласында ҰБТ бойынша дайындық: мектеп оқушыларына арналған топтық сабақтар",
    ]);
  });
  it("вступление собирается из фактов и не повторяет формат", () => {
    const online = landingIntro({ exam: "ЕНТ", online: true }, facts);
    expect(online).toMatch(
      /^На synyp\.kz 4 группы для подготовки к ЕНТ онлайн\. Заниматься можно из любого города\./,
    );
    expect(online).not.toContain("очно");
    expect(online).toContain("В 1 группе первое занятие бесплатно.");
    const city = landingIntro({ exam: "ЕНТ", city: "Астана" }, offline);
    expect(city).toMatch(
      /^На synyp\.kz 3 группы для подготовки к ЕНТ в городе Астана, все очные\./,
    );
    expect(landingIntro({ exam: "ЕНТ", online: true }, facts, kk)).toMatch(
      /^synyp\.kz сайтында ҰБТ бойынша дайындыққа арналған онлайн 4 топ бар\. Кез келген қаладан оқуға болады\./,
    );
  });
  it("вопросы и ответы: на онлайн-странице — как проходят занятия", () => {
    const online = landingFaq(
      { subject: "Английский язык", online: true },
      facts,
    );
    expect(online.map((q) => q.question)).toContain(
      "Как проходят онлайн-занятия?",
    );
    expect(online.map((q) => q.question)).not.toContain(
      "Можно ли заниматься онлайн?",
    );
    const city = landingFaq({ exam: "ЕНТ", city: "Астана" }, offline);
    expect(
      city.find((q) => q.question === "Можно ли заниматься онлайн?"),
    ).toMatchObject({
      answer:
        "Да: для подготовки к ЕНТ 2 группы проходят онлайн — заниматься можно из любого города.",
    });
    expect(city[0]!.question).toBe(
      "Сколько стоят групповые занятия для подготовки к ЕНТ в городе Астана?",
    );
    const kkCity = landingFaq({ exam: "ЕНТ", city: "Астана" }, offline, kk);
    expect(kkCity[1]!.answer).toBe(
      "Иә: ҰБТ бойынша дайындыққа арналған 2 топ онлайн өтеді — кез келген қаладан оқуға болады.",
    );
  });
});

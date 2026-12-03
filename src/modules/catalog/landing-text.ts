import type { LandingFacts } from "./service";
import { dateText, priceText } from "./presentation";

// Тексты страниц предметов, городов и «предмет в городе» для поиска (решение владельца
// от 3 декабря 2026 года). Всё собирается из фактов каталога (landingFacts), поэтому
// текст всегда правдив и у каждой страницы свой. Названия не склоняются: предмет — в
// кавычках («по направлению «Английский язык»»), город — «в городе Алматы».

/** Форма слова для числа: 1 группа, 2 группы, 5 групп, 11 групп, 21 группа. */
export function form(n: number, forms: [string, string, string]) {
  const tens = n % 100,
    ones = n % 10;
  return tens >= 11 && tens <= 14
    ? forms[2]
    : ones === 1
      ? forms[0]
      : ones >= 2 && ones <= 4
        ? forms[1]
        : forms[2];
}
/** «1 группа», «2 группы», «5 групп». */
export function plural(n: number, forms: [string, string, string]) {
  return `${n} ${form(n, forms)}`;
}
const groups = (n: number) => plural(n, ["группа", "группы", "групп"]);
const inGroups = (n: number) => plural(n, ["группе", "группах", "группах"]);
/** «1 группа проходит», «3 группы проходят». */
const pass = (n: number) => form(n, ["проходит", "проходят", "проходят"]);

const school = /\d+\s*класс|школьник/i;
// \w в JavaScript не совпадает с кириллицей — диапазон букв явный.
const preschool = /подготовк[а-яё]* к школе|дошкол/i;
const adult = /взросл|студент/i;
/** «для школьников», «для дошкольников», «для детей», «для взрослых» — по уровням групп. */
export function audience(levels: string[]) {
  const pupils = levels.some((l) => school.test(l));
  const little = levels.some((l) => preschool.test(l));
  const grown = levels.some((l) => adult.test(l));
  if ((pupils || little) && grown) return "для детей и взрослых";
  if (pupils && little) return "для детей";
  if (pupils) return "для школьников";
  if (little) return "для дошкольников";
  if (grown) return "для взрослых";
  return "";
}

export type LandingNames = { subject?: string; city?: string };
function where(n: LandingNames) {
  return [
    n.subject ? `по направлению «${n.subject}»` : "",
    n.city ? `в городе ${n.city}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
function priceRange(f: LandingFacts) {
  return f.minPrice === f.maxPrice
    ? `${priceText(f.minPrice)} в месяц`
    : `от ${priceText(f.minPrice)} до ${priceText(f.maxPrice)} в месяц`;
}
function list(items: string[], max = 6) {
  const shown = items.slice(0, max);
  return shown.join(", ") + (items.length > max ? " и другие" : "");
}
/** «Русский» → «русский»; названия вроде English или C++ не трогаем. */
function language(name: string) {
  return /^[А-ЯЁ][а-яё]+(ий|ый)$/.test(name)
    ? name.toLocaleLowerCase("ru")
    : name;
}

/** Заголовок страницы для поиска. */
export function landingTitle(n: LandingNames, f: LandingFacts) {
  const who = audience(f.levels);
  if (n.subject && n.city)
    return `${n.subject} в городе ${n.city}: групповые занятия${who ? " " + who : ""}`;
  if (n.subject)
    return `${n.subject}: групповые занятия${who ? " " + who : ""}`;
  return `Групповые занятия в городе ${n.city}`;
}

/** Вступительный абзац: сколько групп, форматы, цены, языки, уровни, старт. */
export function landingIntro(n: LandingNames, f: LandingFacts) {
  const parts: string[] = [];
  const one = f.total === 1;
  // На странице города — только очные группы этого города, формат очевиден.
  const formats =
    n.city && !n.subject
      ? ""
      : f.online && f.offline
        ? `: ${f.online} онлайн и ${f.offline} очно`
        : f.online
          ? one
            ? " — онлайн, заниматься можно из любого города"
            : ", все онлайн — заниматься можно из любого города"
          : one
            ? " — очные занятия"
            : ", все очные";
  parts.push(`На synyp.kz ${groups(f.total)} ${where(n)}${formats}.`);
  if (n.city && !n.subject && f.related.length)
    parts.push(`Направления: ${list(f.related.map((r) => r.name))}.`);
  if (n.subject && !n.city && f.related.length)
    parts.push(
      `Очные занятия есть в городах: ${list(f.related.map((r) => r.name))}.`,
    );
  parts.push(`Стоимость — ${priceRange(f)}.`);
  if (f.levels.length) parts.push(`Уровни: ${list(f.levels)}.`);
  if (f.languages.length)
    parts.push(`Язык занятий: ${list(f.languages.map(language))}.`);
  if (f.trial) parts.push(`В ${inGroups(f.trial)} первое занятие бесплатно.`);
  if (f.nextStart) parts.push(`Ближайший старт — ${dateText(f.nextStart)}.`);
  return parts.join(" ");
}

/** Вопросы и ответы страницы; те же тексты идут в разметку FAQPage. */
/** Одинаковый на всех страницах вопрос: в разметку FAQPage он не входит. */
export const ENROLL_QUESTION = "Как записаться в группу?";
export function landingFaq(n: LandingNames, f: LandingFacts) {
  const faq: { question: string; answer: string }[] = [
    {
      question: `Сколько стоят групповые занятия ${where(n)}?`,
      answer: `Сейчас ${priceRange(f)}. Точная цена — в карточке каждой группы. Оплата — напрямую преподавателю, на условиях, которые вы с ним согласуете.`,
    },
  ];
  // Онлайн-группы, доступные тому, кто смотрит эту страницу (для страницы города и
  // «предмет в городе» — онлайн-группы всего сайта или этого направления).
  const online = f.onlineElsewhere;
  faq.push({
    question: "Можно ли заниматься онлайн?",
    answer: online
      ? n.subject
        ? `Да: по направлению «${n.subject}» ${groups(online)} ${pass(online)} онлайн — заниматься можно из любого города.`
        : `Да: ${groups(online)} ${pass(online)} онлайн — заниматься можно из любого города. Их можно найти в каталоге кнопкой «Онлайн».`
      : n.subject
        ? `Сейчас по направлению «${n.subject}» онлайн-групп нет — только очные.`
        : "Сейчас онлайн-групп нет — только очные.",
  });
  if (f.trial)
    faq.push({
      question: "Есть ли бесплатное пробное занятие?",
      answer: `Да, в ${inGroups(f.trial)} первое занятие бесплатно — такие группы отмечены в карточке и находятся кнопкой «Пробное бесплатно».`,
    });
  if (f.languages.length)
    faq.push({
      question: "На каком языке проходят занятия?",
      answer: `Язык указан в каждой группе. Сейчас: ${list(f.languages.map(language), 10)}.`,
    });
  faq.push({
    question: ENROLL_QUESTION,
    answer:
      "Выберите группу и оставьте заявку: из аккаунта родителя — тогда статус виден в кабинете, или без регистрации, указав имя и телефон с WhatsApp. Место закрепляется, когда преподаватель одобрит заявку.",
  });
  return faq;
}

/** Описание для поисковика: до 155 символов, по границе слова. */
export function snippet(text: string, max = 155) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return cut.slice(0, cut.lastIndexOf(" ")).replace(/[,:;—–-]\s*$/, "") + "…";
}

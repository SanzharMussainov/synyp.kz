import type { LandingFacts } from "./service";
import type { Locale } from "@/i18n/paths";
import { dateText, priceText } from "./presentation";

// Тексты подборок для поиска: предмет, город, «предмет в городе», «предмет онлайн»,
// подготовка к экзамену — общая, в городе и онлайн (решения владельца от 3 и 4 декабря
// 2026 года). Всё собирается из фактов каталога (landingFacts), поэтому
// текст всегда правдив и у каждой страницы свой. Названия не склоняются: предмет — в
// кавычках («по направлению «Английский язык»»), город — «в городе Алматы».
//
// Казахский текст — свои шаблоны с тем же смыслом (docs/I18N.md): названия из базы
// переводит словарь (t), город стоит в форме «Алматы қаласында», где окончание у слова
// «қала», а не у названия, поэтому подходит любому городу. Существительное после числа
// в казахском не меняется: «5 топ».

/** Язык текста и перевод названий из базы; по умолчанию — русский без перевода. */
export type LandingI18n = { locale: Locale; t: (text: string) => string };
const russian: LandingI18n = { locale: "ru", t: (text) => text };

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
type Audience = "all" | "children" | "pupils" | "little" | "grown" | "";
/** Кто учится в группах — по исходным (русским) названиям уровней. */
function audienceKind(levels: string[]): Audience {
  const pupils = levels.some((l) => school.test(l));
  const little = levels.some((l) => preschool.test(l));
  const grown = levels.some((l) => adult.test(l));
  if ((pupils || little) && grown) return "all";
  if (pupils && little) return "children";
  if (pupils) return "pupils";
  if (little) return "little";
  if (grown) return "grown";
  return "";
}
const audienceRu: Record<Audience, string> = {
  all: "для детей и взрослых",
  children: "для детей",
  pupils: "для школьников",
  little: "для дошкольников",
  grown: "для взрослых",
  "": "",
};
const audienceKk: Record<Audience, string> = {
  all: "балалар мен ересектерге арналған",
  children: "балаларға арналған",
  pupils: "мектеп оқушыларына арналған",
  little: "мектеп жасына дейінгі балаларға арналған",
  grown: "ересектерге арналған",
  "": "",
};
/** «для школьников», «для дошкольников», «для детей», «для взрослых» — по уровням групп. */
export function audience(levels: string[], locale: Locale = "ru") {
  return (locale === "kk" ? audienceKk : audienceRu)[audienceKind(levels)];
}

/**
 * Что показывает страница: направление или экзамен (названия из базы, по-русски), город
 * или только онлайн-группы.
 */
export type LandingNames = {
  subject?: string;
  exam?: string;
  city?: string;
  online?: boolean;
};
/** «по направлению «Математика»», «для подготовки к ЕНТ» или пусто. */
function topic(n: LandingNames) {
  return n.subject
    ? `по направлению «${n.subject}»`
    : n.exam
      ? `для подготовки к ${n.exam}`
      : "";
}
function where(n: LandingNames) {
  return [
    topic(n),
    n.city ? `в городе ${n.city}` : "",
    n.online ? "онлайн" : "",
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

// ---- Казахский текст
/** «Ағылшын тілі» бағыты бойынша», «ҰБТ бойынша дайындыққа арналған» или пусто. */
function topicKk(n: LandingNames, i: LandingI18n) {
  return n.subject
    ? `«${i.t(n.subject)}» бағыты бойынша`
    : n.exam
      ? `${i.t(n.exam)} бойынша дайындыққа арналған`
      : "";
}
/** «Алматы қаласында «Ағылшын тілі» бағыты бойынша». */
function whereKk(n: LandingNames, i: LandingI18n) {
  return [
    n.city ? `${i.t(n.city)} қаласында` : "",
    topicKk(n, i),
    n.online ? "онлайн" : "",
  ]
    .filter(Boolean)
    .join(" ");
}
/** «айына 10 000 ₸» или «айына 10 000 ₸ – 25 000 ₸». */
function priceRangeKk(f: LandingFacts) {
  return f.minPrice === f.maxPrice
    ? `айына ${priceText(f.minPrice)}`
    : `айына ${priceText(f.minPrice)} – ${priceText(f.maxPrice)}`;
}
function listKk(items: string[], max = 6) {
  const shown = items.slice(0, max);
  return shown.join(", ") + (items.length > max ? " және басқалары" : "");
}
/** «Орыс тілі» → «орыс тілі» внутри предложения. */
function languageKk(name: string, i: LandingI18n) {
  const text = i.t(name);
  return / тілі$/.test(text) ? text.toLocaleLowerCase("kk") : text;
}
function titleKk(n: LandingNames, f: LandingFacts, i: LandingI18n) {
  const who = audience(f.levels, "kk");
  const lessons = (who ? who + " " : "") + "топтық сабақтар";
  if (n.exam) {
    const exam = i.t(n.exam);
    if (n.city)
      return `${i.t(n.city)} қаласында ${exam} бойынша дайындық: ${lessons}`;
    if (n.online) return `${exam} бойынша онлайн дайындық: ${lessons}`;
    return `${exam} бойынша дайындық: ${lessons}`;
  }
  if (n.subject && n.online) return `${i.t(n.subject)} онлайн: ${lessons}`;
  if (n.subject && n.city)
    return `${i.t(n.subject)}, ${i.t(n.city)} қаласы: ${lessons}`;
  if (n.subject) return `${i.t(n.subject)}: ${lessons}`;
  return `${i.t(n.city!)} қаласындағы топтық сабақтар`;
}
function introKk(n: LandingNames, f: LandingFacts, i: LandingI18n) {
  const parts: string[] = [];
  const one = f.total === 1;
  const formats =
    (n.city && !n.subject && !n.exam) || n.online
      ? ""
      : f.online && f.offline
        ? `: ${f.online} онлайн және ${f.offline} бетпе-бет`
        : f.online
          ? one
            ? " — онлайн, кез келген қаладан оқуға болады"
            : ", барлығы онлайн — кез келген қаладан оқуға болады"
          : one
            ? " — бетпе-бет сабақтар"
            : ", барлығы бетпе-бет";
  parts.push(
    `synyp.kz сайтында ${whereKk(n, i)} ${f.total} топ бар${formats}.`,
  );
  if (n.online) parts.push("Кез келген қаладан оқуға болады.");
  if (n.city && !n.subject && !n.exam && f.related.length)
    parts.push(`Бағыттар: ${listKk(f.related.map((r) => i.t(r.name)))}.`);
  if ((n.subject || n.exam) && !n.city && f.related.length)
    parts.push(
      `Бетпе-бет сабақтар мына қалаларда бар: ${listKk(f.related.map((r) => i.t(r.name)))}.`,
    );
  parts.push(`Бағасы — ${priceRangeKk(f)}.`);
  if (f.levels.length)
    parts.push(`Деңгейлер: ${listKk(f.levels.map((l) => i.t(l)))}.`);
  if (f.languages.length)
    parts.push(
      `Сабақ тілі: ${listKk(f.languages.map((l) => languageKk(l, i)))}.`,
    );
  if (f.trial) parts.push(`${f.trial} топта алғашқы сабақ тегін.`);
  if (f.nextStart)
    parts.push(
      `Ең жақын басталу күні — ${dateText(f.nextStart, "kk").replace(/\.$/, "")}.`,
    );
  return parts.join(" ");
}
function faqKk(n: LandingNames, f: LandingFacts, i: LandingI18n) {
  const about = topicKk(n, i);
  const faq: { question: string; answer: string }[] = [
    {
      question: `${whereKk(n, i)} топтық сабақтар қанша тұрады?`,
      answer: `Қазір ${priceRangeKk(f)}. Нақты баға әр топтың карточкасында көрсетілген. Төлем мұғалімге тікелей, сіз онымен келісетін шарттар бойынша жасалады.`,
    },
  ];
  const online = f.onlineElsewhere;
  faq.push(
    n.online
      ? {
          question: "Онлайн сабақтар қалай өтеді?",
          answer:
            "Карточкадағы уақыт топтың уақыт белдеуі бойынша көрсетілген. Бағдарлама мен сабақ өтетін платформаны мұғалімнен нақтылаңыз: оның байланыс деректері өтінім мақұлданғаннан кейін ашылады.",
        }
      : {
          question: "Онлайн оқуға бола ма?",
          answer: online
            ? about
              ? `Иә: ${about} ${online} топ онлайн өтеді — кез келген қаладан оқуға болады.`
              : `Иә: ${online} топ онлайн өтеді — кез келген қаладан оқуға болады. Оларды каталогтан «Онлайн» батырмасы арқылы табуға болады.`
            : about
              ? `Қазір ${about} онлайн топтар жоқ — тек бетпе-бет сабақтар.`
              : "Қазір онлайн топтар жоқ — тек бетпе-бет сабақтар.",
        },
  );
  if (f.trial)
    faq.push({
      question: "Тегін сынақ сабағы бар ма?",
      answer: `Иә, ${f.trial} топта алғашқы сабақ тегін — мұндай топтар карточкада белгіленген, оларды «${i.t("Пробное бесплатно")}» батырмасы арқылы табуға болады.`,
    });
  if (f.languages.length)
    faq.push({
      question: "Сабақтар қай тілде өтеді?",
      answer: `Тіл әр топта көрсетілген. Қазір: ${listKk(
        f.languages.map((l) => languageKk(l, i)),
        10,
      )}.`,
    });
  faq.push({
    question: ENROLL_QUESTION_KK,
    answer:
      "Топты таңдап, өтінім қалдырыңыз: ата-ана аккаунтынан — сонда өтінімнің мәртебесі кабинетте көрінеді, немесе тіркелусіз, атыңыз бен WhatsApp нөміріңізді көрсетіп. Мұғалім өтінімді мақұлдаған кезде орын бекітіледі.",
  });
  return faq;
}

/** Заголовок страницы для поиска. */
export function landingTitle(
  n: LandingNames,
  f: LandingFacts,
  i: LandingI18n = russian,
) {
  if (i.locale === "kk") return titleKk(n, f, i);
  const who = audience(f.levels);
  const lessons = `групповые занятия${who ? " " + who : ""}`;
  if (n.exam) {
    if (n.city) return `Подготовка к ${n.exam} в городе ${n.city}: ${lessons}`;
    if (n.online) return `Подготовка к ${n.exam} онлайн: ${lessons}`;
    return `Подготовка к ${n.exam}: ${lessons}`;
  }
  if (n.subject && n.online) return `${n.subject} онлайн: ${lessons}`;
  if (n.subject && n.city)
    return `${n.subject} в городе ${n.city}: групповые занятия${who ? " " + who : ""}`;
  if (n.subject)
    return `${n.subject}: групповые занятия${who ? " " + who : ""}`;
  return `Групповые занятия в городе ${n.city}`;
}

/** Вступительный абзац: сколько групп, форматы, цены, языки, уровни, старт. */
export function landingIntro(
  n: LandingNames,
  f: LandingFacts,
  i: LandingI18n = russian,
) {
  if (i.locale === "kk") return introKk(n, f, i);
  const parts: string[] = [];
  const one = f.total === 1;
  // На странице города — только очные группы этого города, на странице «онлайн» —
  // только онлайн-группы: формат очевиден.
  const formats =
    (n.city && !n.subject && !n.exam) || n.online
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
  if (n.online) parts.push("Заниматься можно из любого города.");
  if (n.city && !n.subject && !n.exam && f.related.length)
    parts.push(`Направления: ${list(f.related.map((r) => r.name))}.`);
  if ((n.subject || n.exam) && !n.city && f.related.length)
    parts.push(
      `Очные занятия есть в городах: ${list(f.related.map((r) => r.name))}.`,
    );
  parts.push(`Стоимость — ${priceRange(f)}.`);
  if (f.levels.length) parts.push(`Уровни: ${list(f.levels)}.`);
  if (f.languages.length)
    parts.push(`Язык занятий: ${list(f.languages.map(language))}.`);
  if (f.trial) parts.push(`В ${inGroups(f.trial)} первое занятие бесплатно.`);
  // Дата уже кончается точкой: «15 января 2027 г.».
  if (f.nextStart)
    parts.push(
      `Ближайший старт — ${dateText(f.nextStart).replace(/\.$/, "")}.`,
    );
  return parts.join(" ");
}

/** Вопросы и ответы страницы; те же тексты идут в разметку FAQPage. */
/** Одинаковый на всех страницах вопрос: в разметку FAQPage он не входит. */
export const ENROLL_QUESTION = "Как записаться в группу?";
const ENROLL_QUESTION_KK = "Топқа қалай жазылуға болады?";
export const ENROLL_QUESTIONS = new Set([ENROLL_QUESTION, ENROLL_QUESTION_KK]);
export function landingFaq(
  n: LandingNames,
  f: LandingFacts,
  i: LandingI18n = russian,
) {
  if (i.locale === "kk") return faqKk(n, f, i);
  const faq: { question: string; answer: string }[] = [
    {
      question: `Сколько стоят групповые занятия ${where(n)}?`,
      answer: `Сейчас ${priceRange(f)}. Точная цена — в карточке каждой группы. Оплата — напрямую преподавателю, на условиях, которые вы с ним согласуете.`,
    },
  ];
  // Онлайн-группы, доступные тому, кто смотрит эту страницу (для страницы города и
  // «предмет в городе» — онлайн-группы всего сайта или этого направления).
  const online = f.onlineElsewhere;
  const about = topic(n);
  faq.push(
    n.online
      ? {
          question: "Как проходят онлайн-занятия?",
          answer:
            "Время в карточке указано по часовому поясу группы. Программу и платформу для занятий уточните у преподавателя: его контакты откроются после одобрения заявки.",
        }
      : {
          question: "Можно ли заниматься онлайн?",
          answer: online
            ? about
              ? `Да: ${about} ${groups(online)} ${pass(online)} онлайн — заниматься можно из любого города.`
              : `Да: ${groups(online)} ${pass(online)} онлайн — заниматься можно из любого города. Их можно найти в каталоге кнопкой «Онлайн».`
            : about
              ? `Сейчас ${about} онлайн-групп нет — только очные.`
              : "Сейчас онлайн-групп нет — только очные.",
        },
  );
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

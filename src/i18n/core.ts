import { withLocale, type Locale } from "./paths";

// Ядро перевода без словарей (docs/I18N.md). Словарь передаёт вызывающий: сервер —
// весь (src/i18n/locale.ts), браузер — только строки клиентских компонентов
// (src/i18n/kk/client.ts), чтобы русским посетителям не грузить лишнего.
export type Dictionary = Readonly<Record<string, string>>;
export type Vars = Record<string, string | number>;

/** Подстановка {имя} → значение; неизвестное имя остаётся как есть. */
export function format(text: string, vars?: Vars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(vars, name) ? String(vars[name]) : match,
  );
}

/** Русская форма слова после числа: 1 место, 2 места, 5 мест, 11 мест, 21 место. */
export function russianForm(
  n: number,
  forms: readonly [string, string, string],
) {
  const tens = Math.abs(n) % 100;
  const units = tens % 10;
  if (tens > 10 && tens < 20) return forms[2];
  if (units === 1) return forms[0];
  if (units >= 2 && units <= 4) return forms[1];
  return forms[2];
}

/**
 * Пометка «ключ перевода»: строка возвращается как есть, переводит её t() позже
 * (подписи в объектах вне компонента, сообщения об ошибках). tests/i18n.test.ts
 * считает такие строки ключами словаря.
 */
export const msg = <T extends string>(text: T) => text;

/** Заголовок языка для запросов к API из форм: сообщения ответа придут на нём. */
export const LANG_HINT = "x-synyp-lang";

export type I18n = {
  locale: Locale;
  /** t("Каталог занятий"); t("Свободно {n} из {total}", { n, total }). */
  t: (text: string, vars?: Vars) => string;
  /**
   * Число со словом: tn(3, ["{n} место", "{n} места", "{n} мест"]). Русский выбирает
   * форму; в казахском существительное после числа не меняется, поэтому ключ словаря —
   * первая форма: "{n} место" → "{n} орын". Своё значение n — в vars ({ n: "1 000" }).
   */
  tn: (
    n: number,
    forms: readonly [string, string, string],
    vars?: Vars,
  ) => string;
  /** Внутренняя ссылка на том же языке: lp("/groups") → /kk/groups. */
  lp: (href: string) => string;
};

export function makeI18n(locale: Locale, dictionary: Dictionary): I18n {
  const t = (text: string, vars?: Vars) =>
    format(locale === "kk" ? (dictionary[text] ?? text) : text, vars);
  return {
    locale,
    t,
    tn: (n, forms, vars) =>
      locale === "kk"
        ? t(forms[0], { n, ...vars })
        : format(russianForm(n, forms), { n, ...vars }),
    lp: (href) => withLocale(href, locale),
  };
}

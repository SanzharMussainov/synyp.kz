import { Fragment, type CSSProperties, type ReactNode } from "react";

/** Тире не начинает строку: перед ним неразрывный пробел (для заголовков и крупных подписей). */
export const keepDash = (text: string) => text.replace(/ (?=—)/g, "\u00a0");

/** Часть заголовка: текст, выделенные маркером слова или перенос строки. */
export type TitlePart = string | { mark: string } | { br: true };

/**
 * Заголовок по словам: каждое слово — <span class="motion-word"> со своим номером
 * --i, и CSS проявляет слова по очереди (globals.css). Пробелы остаются текстом:
 * поиск, чтение экранным диктором и переносы строк те же, что у обычного заголовка.
 * Тексты приходят уже переведёнными, поэтому порядок слов — любого языка.
 */
export function Words({
  parts,
  markClassName = "hero-mark text-primary",
}: {
  parts: TitlePart[];
  markClassName?: string;
}) {
  let index = 0;
  const words = (text: string): ReactNode[] =>
    keepDash(text)
      // Неразрывный пробел остаётся внутри слова: строка на нём не переносится.
      .split(/([^\S\u00a0]+)/)
      .filter(Boolean)
      .map((piece, key) => {
        if (/^\s+$/.test(piece)) return piece;
        const i = index++;
        return (
          <span
            key={key}
            className="motion-word"
            style={{ "--i": i } as CSSProperties}
          >
            {piece}
          </span>
        );
      });
  return parts.map((part, key) => {
    if (typeof part === "string")
      return <Fragment key={key}>{words(part)}</Fragment>;
    if ("br" in part) return <br key={key} />;
    const first = index;
    return (
      <span
        key={key}
        className={markClassName}
        style={{ "--i": first } as CSSProperties}
      >
        {words(part.mark)}
      </span>
    );
  });
}

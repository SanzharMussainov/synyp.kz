import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { keepDash, Words } from "@/components/ui/words";

describe("Тире в заголовках", () => {
  it("держится за предыдущее слово и не начинает строку", () => {
    expect(keepDash("Свои ученики — без комиссии")).toBe(
      "Свои ученики\u00a0— без комиссии",
    );
    expect(keepDash("Без тире")).toBe("Без тире");
  });
  it("в заголовке по словам остаётся в одном слове, текст не меняется", () => {
    const html = renderToStaticMarkup(
      createElement(Words, {
        parts: ["Комиссия — только за ", { mark: "неделю" }],
      }),
    );
    expect(html).toContain(">Комиссия\u00a0—</span> ");
    expect(html.match(/class="motion-word"/g)).toHaveLength(4);
    expect(html.replace(/<[^>]+>/g, "").replace(/\u00a0/g, " ")).toBe(
      "Комиссия — только за неделю",
    );
  });
});

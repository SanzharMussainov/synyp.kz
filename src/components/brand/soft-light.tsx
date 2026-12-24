import type { Tone } from "@/components/ui/tone";

// Классы перечислены целиком: так их проще найти в globals.css.
const glows: Record<Tone, string> = {
  peach: "glow-peach",
  mint: "glow-mint",
  lilac: "glow-lilac",
  sun: "glow-sun",
  sky: "glow-sky",
  sand: "glow-sand",
};
const places = ["glow-a", "glow-b", "glow-c"] as const;

/**
 * «Мягкий свет» — пятна пастельного света за первым экраном страницы (до трёх, по
 * тонам предметов). Только оформление: без текста, мимо мыши и экранного диктора.
 * Родителю нужен relative и НЕ нужен isolate: пятна ниже края родителя, и с isolate они
 * ложатся поверх следующего блока (кнопки фильтров каталога выглядели выцветшими).
 */
export function SoftLight({
  tones = ["peach", "lilac", "sun"],
  className = "",
}: {
  tones?: Tone[];
  className?: string;
}) {
  return (
    <div aria-hidden className={`soft-light ${className}`}>
      {tones.slice(0, places.length).map((tone, i) => (
        <span
          key={i}
          className={`glow motion-glow ${places[i]} ${glows[tone]}`}
        />
      ))}
    </div>
  );
}

import {
  BookOpen,
  Calculator,
  Code2,
  FlaskConical,
  Globe2,
  GraduationCap,
  Music,
  Palette,
  Sparkles,
  type LucideIcon,
} from "lucide-react";

// Пастельные тона дизайн-системы «Мягкий свет». Классы перечислены целиком,
// чтобы Tailwind видел их при сборке.
export const tones = {
  peach: { bg: "bg-peach", ink: "text-peach-ink", line: "border-peach-line" },
  mint: { bg: "bg-mint", ink: "text-mint-ink", line: "border-mint-line" },
  lilac: { bg: "bg-lilac", ink: "text-lilac-ink", line: "border-lilac-line" },
  sun: { bg: "bg-sun", ink: "text-sun-ink", line: "border-sun-line" },
  sky: { bg: "bg-sky", ink: "text-sky-ink", line: "border-sky-line" },
  sand: { bg: "bg-sand", ink: "text-sand-ink", line: "border-sand-line" },
} as const;
export type Tone = keyof typeof tones;

const known: [RegExp, Tone, LucideIcon][] = [
  [/матем|алгебр|геометр|math/i, "peach", Calculator],
  [
    /англ|язык|қазақ|казах|немец|франц|китай|корей|english|language/i,
    "mint",
    Globe2,
  ],
  [/программ|информат|код|робот|python|code|it\b/i, "lilac", Code2],
  [/музык|вокал|гитар|фортеп|танц|music/i, "sun", Music],
  [/рисов|живопис|дизайн|творч|art/i, "sun", Palette],
  [/физик|хими|биолог|наук|science/i, "sky", FlaskConical],
  [/школ|экзам|ент|sat|ielts|ниш|класс|exam/i, "sky", GraduationCap],
  [/навык|skill/i, "sand", Sparkles],
];
const cycle: Tone[] = ["peach", "mint", "lilac", "sun", "sky"];

/** Тон и значок предмета или направления: по смыслу названия, иначе стабильно по ключу. */
export function subjectStyle(name: string, key = name) {
  for (const [pattern, tone, Icon] of known)
    if (pattern.test(name)) return { tone, ...tones[tone], Icon };
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  const tone = cycle[hash % cycle.length]!;
  return { tone, ...tones[tone], Icon: BookOpen };
}

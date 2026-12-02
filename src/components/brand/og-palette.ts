// Цвета «Мягкого света» для картинок превью (next/og, ImageResponse): CSS-переменные там
// недоступны, поэтому значения повторяют токены src/app/globals.css. Совпадение проверяет
// tests/og-palette.test.ts — меняя токен, меняйте и его здесь.
export const ogPalette = {
  background: "#fffbf7",
  foreground: "#2b2433",
  card: "#ffffff",
  primary: "#b8541f",
  primaryInk: "#a04818",
  mutedForeground: "#5a4f63",
  border: "#efe4da",
  mint: "#ddf3ea",
  mintInk: "#1f6b4f",
  tones: {
    peach: { bg: "#fde6d5", ink: "#8a3f12" },
    mint: { bg: "#ddf3ea", ink: "#1f6b4f" },
    lilac: { bg: "#ece6ff", ink: "#4b3d8f" },
    sun: { bg: "#fff1c9", ink: "#6e5208" },
    sky: { bg: "#e3eefb", ink: "#2d5a8c" },
    sand: { bg: "#f6f0ea", ink: "#5a4f63" },
  },
} as const;

/** Имя токена в globals.css для каждого значения палитры (для проверки). */
export const ogTokenNames: Record<string, string> = {
  background: "--background",
  foreground: "--foreground",
  card: "--card",
  primary: "--primary",
  primaryInk: "--primary-ink",
  mutedForeground: "--muted-foreground",
  border: "--border",
  mint: "--mint",
  mintInk: "--mint-ink",
  "peach.bg": "--peach",
  "peach.ink": "--peach-ink",
  "mint.bg": "--mint",
  "mint.ink": "--mint-ink",
  "lilac.bg": "--lilac",
  "lilac.ink": "--lilac-ink",
  "sun.bg": "--sun",
  "sun.ink": "--sun-ink",
  "sky.bg": "--sky",
  "sky.ink": "--sky-ink",
  "sand.bg": "--sand",
  "sand.ink": "--sand-ink",
};

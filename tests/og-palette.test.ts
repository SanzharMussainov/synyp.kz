import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ogPalette, ogTokenNames } from "@/components/brand/og-palette";

// Картинки превью не видят CSS-переменных: их цвета обязаны совпадать с токенами.
it("цвета картинок превью совпадают с токенами «Мягкого света»", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const token = (name: string) =>
    new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`)
      .exec(css)?.[1]
      ?.toLowerCase();
  const value = (path: string) =>
    path.includes(".")
      ? (ogPalette.tones as Record<string, Record<string, string>>)[
          path.split(".")[0]!
        ]![path.split(".")[1]!]
      : (ogPalette as unknown as Record<string, string>)[path];
  for (const [path, name] of Object.entries(ogTokenNames))
    expect({ path, value: value(path) }).toEqual({ path, value: token(name) });
  // Каждый тон предметов из src/components/ui/tone.tsx есть в палитре.
  const tones = readFileSync("src/components/ui/tone.tsx", "utf8");
  for (const [, tone] of tones.matchAll(/^\s{2}(\w+): \{ bg: "bg-/gm))
    expect(Object.keys(ogPalette.tones)).toContain(tone);
});

// Текст картинки — только символы её шрифта, иначе next/og скачивает шрифты из сети.
it("таблица символов превью совпадает со шрифтом next/og и очищает текст", async () => {
  const { ogSafe, ogSupported } = await import("@/components/brand/og-glyphs");
  const font = readFileSync(
    "node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf",
  );
  const tables = font.readUInt16BE(4);
  let cmap = 0;
  for (let i = 0; i < tables; i++)
    if (font.toString("ascii", 12 + i * 16, 16 + i * 16) === "cmap")
      cmap = font.readUInt32BE(12 + i * 16 + 8);
  const inFont = new Set<number>();
  for (let i = 0; i < font.readUInt16BE(cmap + 2); i++) {
    const at = cmap + font.readUInt32BE(cmap + 4 + i * 8 + 4);
    if (font.readUInt16BE(at) !== 4) continue;
    const segments = font.readUInt16BE(at + 6) / 2;
    for (let s = 0; s < segments; s++) {
      const end = font.readUInt16BE(at + 14 + s * 2);
      const start = font.readUInt16BE(at + 16 + segments * 2 + s * 2);
      for (let c = start; c <= end && c < 0xffff; c++) inFont.add(c);
    }
  }
  for (let c = 32; c < 0x3000; c++)
    expect({ c, ok: ogSupported(String.fromCodePoint(c)) }).toEqual({
      c,
      ok: inFont.has(c),
    });
  expect(ogSafe("Шахматы ♟️ для детей ★ 5000 ₸ 🙂")).toBe(
    "Шахматы для детей 5000",
  );
  expect(ogSafe("Қазақ тілі: Әліппе")).toBe("Қазақ тілі: Әліппе");
});

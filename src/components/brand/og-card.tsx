import { ogPalette } from "./og-palette";
import { ogSafe } from "./og-glyphs";

export const ogSize = { width: 1200, height: 630 };

type Tone = keyof typeof ogPalette.tones;

/**
 * Карточка для превью ссылки (WhatsApp, Telegram, соцсети): next/og рисует её в PNG
 * 1200×630 шрифтом Geist по умолчанию (в нём есть русские и казахские буквы, но нет
 * знака ₸ — цены пишутся «тг»). Только flex-разметка: ImageResponse не знает grid.
 */
export function OgCard({
  chip,
  title,
  lines = [],
  price,
  badge,
  footer,
  tone = "peach",
}: {
  chip?: string;
  title: string;
  lines?: string[];
  price?: string;
  badge?: string;
  footer?: string;
  tone?: Tone;
}) {
  const t = ogPalette.tones[tone];
  // Только символы шрифта: иначе next/og скачивает шрифты из интернета (og-glyphs.ts).
  chip = chip && ogSafe(chip);
  title = ogSafe(title);
  lines = lines.map(ogSafe).filter(Boolean);
  price = price && ogSafe(price);
  badge = badge && ogSafe(badge);
  footer = footer && ogSafe(footer);
  // Длинное название уменьшаем, чтобы оно уместилось в три строки.
  const titleSize = title.length > 70 ? 52 : title.length > 40 ? 60 : 68;
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        background: ogPalette.background,
        padding: 48,
        color: ogPalette.foreground,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: 18,
              background: ogPalette.primary,
              color: ogPalette.card,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 40,
            }}
          >
            s.
          </div>
          <div style={{ display: "flex", fontSize: 38 }}>
            <span>synyp</span>
            <span style={{ color: ogPalette.primary }}>.kz</span>
          </div>
        </div>
        {chip && (
          <div
            style={{
              display: "flex",
              background: t.bg,
              color: t.ink,
              borderRadius: 999,
              padding: "10px 26px",
              fontSize: 28,
              maxWidth: 620,
            }}
          >
            {chip}
          </div>
        )}
      </div>
      <div
        style={{
          marginTop: 32,
          flexGrow: 1,
          display: "flex",
          flexDirection: "column",
          background: ogPalette.card,
          borderRadius: 40,
          border: `2px solid ${ogPalette.border}`,
          padding: "40px 48px",
        }}
      >
        <div
          style={{
            display: "flex",
            fontSize: titleSize,
            lineHeight: 1.1,
            maxHeight: titleSize * 1.1 * 3,
            overflow: "hidden",
          }}
        >
          {title}
        </div>
        <div
          style={{
            marginTop: 20,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            fontSize: 30,
            color: ogPalette.mutedForeground,
          }}
        >
          {lines.slice(0, 2).map((line) => (
            <div key={line} style={{ display: "flex" }}>
              {line}
            </div>
          ))}
        </div>
        <div
          style={{
            marginTop: "auto",
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "space-between",
            gap: 24,
          }}
        >
          {price ? (
            <div
              style={{
                display: "flex",
                fontSize: 56,
                color: ogPalette.primaryInk,
              }}
            >
              {price}
            </div>
          ) : (
            <div style={{ display: "flex" }} />
          )}
          {badge && (
            <div
              style={{
                display: "flex",
                background: ogPalette.mint,
                color: ogPalette.mintInk,
                borderRadius: 20,
                padding: "12px 24px",
                fontSize: 28,
              }}
            >
              {badge}
            </div>
          )}
        </div>
      </div>
      {footer && (
        <div
          style={{
            marginTop: 20,
            display: "flex",
            fontSize: 26,
            color: ogPalette.mutedForeground,
          }}
        >
          {footer}
        </div>
      )}
    </div>
  );
}

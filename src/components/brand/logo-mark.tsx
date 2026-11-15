// Монограмма synyp.kz: буква s и точка из «.kz» в скруглённом квадрате.
// Цвета — токены дизайн-системы; значок вкладки — та же форма в src/app/icon.svg.
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={className}>
      <rect
        x="4"
        y="4"
        width="56"
        height="56"
        rx="17"
        className="fill-primary"
      />
      <path
        d="M43.28 17.9A12 12 0 1 0 32 34A12 12 0 1 1 20.72 50.1"
        transform="translate(27 32) scale(.6) translate(-32 -34)"
        fill="none"
        strokeWidth={10.5}
        strokeLinecap="round"
        className="stroke-primary-foreground"
      />
      <circle cx="48" cy="44.3" r="4.6" className="brand-dot fill-peach" />
    </svg>
  );
}

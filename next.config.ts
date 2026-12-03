import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.SYNYP_STANDALONE === "1"
    ? { output: "standalone" as const }
    : {}),
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: { authInterrupts: true },
  // Казахская версия: /kk/... — тот же маршрут без префикса (docs/I18N.md). Язык ставит
  // src/proxy.ts по исходному адресу: proxy работает раньше этих правил. API, файлы
  // Next и двойной префикс не переписываются и отвечают 404: иначе /kk/api/internal/...
  // обошёл бы закрытие /api/internal в ops/Caddyfile. Правила проверяет
  // tests/i18n.test.ts.
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/kk", destination: "/" },
        {
          source: "/kk/:path((?!api(?:/|$)|_next(?:/|$)|kk(?:/|$)).+)",
          destination: "/:path",
        },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          // Чужое окно, открытое со ссылки на наш сайт, не получает доступа к нашему.
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;

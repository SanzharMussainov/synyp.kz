// Content Security Policy with a fresh nonce for every page request (Next.js 16 proxy).
// Next.js reads the nonce from the request's Content-Security-Policy header and puts it
// on its own scripts; every page of this application is rendered dynamically, which a
// per-request nonce requires. Scripts: only those with the nonce and what they load
// ('strict-dynamic'); no inline event handlers, no foreign origins, no plugins, no
// framing. Styles allow inline attributes (one avatar component positions an image).
import { NextResponse, type NextRequest } from "next/server";

export function contentSecurityPolicy(nonce: string, development: boolean) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy(
    nonce,
    process.env.NODE_ENV === "development",
  );
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  // Путь страницы для возврата после входа (pageUser). Заголовок задаёт только
  // proxy: присланное клиентом значение перезаписывается.
  headers.set(
    "x-synyp-path",
    request.nextUrl.pathname + request.nextUrl.search,
  );
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: [
    {
      // API responses are JSON, CSV and images; static assets carry no markup.
      source: "/((?!api/|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};

// src/proxy.ts: a fresh CSP nonce on every page request, the page path and the language
// for the server components. Both headers are set only by the proxy: values sent by the
// client are overwritten (otherwise a link could switch the language or the return path).
import { expect, it } from "vitest";
import { NextRequest } from "next/server";
import { config, proxy } from "@/proxy";
import { LOCALE_HEADER } from "@/i18n/paths";

// NextResponse.next({ request: { headers } }) hands the new request headers to Next.js
// as x-middleware-request-<name>.
const forwarded = (response: Response, name: string) =>
  response.headers.get("x-middleware-request-" + name.toLowerCase());

it("PROXY-01 каждый ответ получает CSP с новым nonce, и тот же nonce уходит странице", () => {
  const first = proxy(new NextRequest("http://127.0.0.1:3000/groups"));
  const second = proxy(new NextRequest("http://127.0.0.1:3000/groups"));
  const policy = first.headers.get("Content-Security-Policy")!;
  const nonce = /'nonce-([A-Za-z0-9+/=]+)'/.exec(policy)?.[1];
  expect(nonce).toBeTruthy();
  expect(forwarded(first, "Content-Security-Policy")).toBe(policy);
  expect(second.headers.get("Content-Security-Policy")).not.toBe(policy);
  expect(policy).not.toContain("unsafe-eval");
});

it("PROXY-02 язык и путь берутся из адреса, а не из заголовков клиента", () => {
  const kk = proxy(
    new NextRequest("http://127.0.0.1:3000/kk/groups?subject=math", {
      headers: { [LOCALE_HEADER]: "ru", "x-synyp-path": "//evil.test" },
    }),
  );
  expect(forwarded(kk, LOCALE_HEADER)).toBe("kk");
  expect(forwarded(kk, "x-synyp-path")).toBe("/kk/groups?subject=math");
  for (const path of ["/", "/groups", "/kkk", "/help/kk"]) {
    const ru = proxy(
      new NextRequest("http://127.0.0.1:3000" + path, {
        headers: { [LOCALE_HEADER]: "kk" },
      }),
    );
    expect(forwarded(ru, LOCALE_HEADER), path).toBe("ru");
  }
  expect(
    forwarded(
      proxy(new NextRequest("http://127.0.0.1:3000/kk")),
      LOCALE_HEADER,
    ),
  ).toBe("kk");
});

it("PROXY-03 proxy не обрабатывает API и статические файлы", () => {
  const source = new RegExp("^" + config.matcher[0]!.source + "$");
  for (const path of ["/", "/groups", "/kk/groups", "/teacher/applications"])
    expect(source.test(path), path).toBe(true);
  for (const path of [
    "/api/health",
    "/api/guest-applications",
    "/_next/static/chunks/app.js",
    "/_next/image",
    "/favicon.ico",
  ])
    expect(source.test(path), path).toBe(false);
});

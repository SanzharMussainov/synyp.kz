// Динамические проверки аудита безопасности 4 декабря 2026 года (методика OWASP WSTG):
// заголовки, проверка Origin, внутренние адреса, обходы через /kk, инъекции в каталог,
// обход путей и одинаковый ответ гостевой формы. Только изолированный сервер 3003 и
// synyp_test (guard), синтетические данные.
import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { db } from "../src/lib/db";
import { startServer, stopServer } from "./server";
import { guard } from "./guard";
guard();
const origin = "http://127.0.0.1:3003";

test.beforeAll(async () => {
  await startServer();
});
test.afterAll(async () => {
  await stopServer();
  await db.$disconnect();
});

test("SEC02 заголовки безопасности страниц и API", async ({ request }) => {
  for (const path of ["/", "/kk", "/groups", "/login"]) {
    const r = await request.get(path);
    expect(r.status()).toBe(200);
    const h = r.headers();
    expect(h["content-security-policy"]).toMatch(
      /script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/,
    );
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["content-security-policy"]).not.toContain("unsafe-eval");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("no-referrer");
    expect(h["cross-origin-opener-policy"]).toBe("same-origin");
    expect(h["x-powered-by"]).toBeUndefined();
  }
  const session = await request.get("/api/auth/session");
  expect(session.headers()["cache-control"]).toContain("no-store");
  expect(await session.json()).toEqual({ user: null });
});

test("SEC03 чужой Origin, метод и размер запроса отклоняются", async ({
  request,
}) => {
  for (const path of [
    "/api/auth/login",
    "/api/auth/register",
    "/api/auth/forgot-password",
    "/api/guest-applications",
    "/api/applications",
    "/api/teaching",
    "/api/admin",
    "/api/finance",
    "/api/contributions",
  ]) {
    for (const foreign of ["https://evil.example", "null", ""]) {
      const r = await request.post(path, {
        headers: foreign ? { Origin: foreign } : {},
        data: { email: "x@example.test", password: "x".repeat(12) },
      });
      expect(r.status(), `${path} ${foreign}`).toBe(403);
    }
  }
  const put = await request.fetch("/api/auth/login", {
    method: "PUT",
    headers: { Origin: origin },
    data: {},
  });
  expect(put.status()).toBe(405);
  const form = await request.post("/api/auth/login", {
    headers: { Origin: origin },
    form: { email: "x@example.test", password: "x" },
  });
  expect(form.status()).toBe(415);
  const big = await request.post("/api/auth/login", {
    headers: { Origin: origin, "Content-Type": "application/json" },
    data: JSON.stringify({ email: "x@example.test", pad: "x".repeat(20000) }),
  });
  expect(big.status()).toBe(413);
});

test("SEC04 внутренние адреса и обходы через /kk и кодирование", async ({
  request,
}) => {
  for (const auth of [undefined, "Bearer wrong", "Bearer "]) {
    const r = await request.post("/api/internal/mail", {
      headers: auth ? { Authorization: auth } : {},
    });
    expect(r.status()).toBe(404);
  }
  for (const path of [
    "/kk/api/internal/mail",
    "/kk/api/auth/session",
    "/kk/_next/static/x.js",
    "/kk/kk/groups",
  ])
    expect((await request.get(path)).status(), path).toBe(404);
  // Двойной слэш, обратная косая черта и закодированные слэши не уводят на чужой сайт.
  // Полный адрес: относительный «//evil.example» Playwright отправил бы на чужой хост.
  for (const path of [
    "//evil.example/",
    "/kk//evil.example/",
    "/\\evil.example/",
    "/%2F%2Fevil.example/",
  ]) {
    const r = await request.get(origin + path, { maxRedirects: 0 });
    expect(new URL(r.url()).host).toBe("127.0.0.1:3003");
    const location = r.headers()["location"] ?? "";
    expect(location, path).not.toMatch(/^(https?:)?\/\/(?!127\.0\.0\.1:3003)/);
    expect(location, path).not.toMatch(/^\/[\\/]/);
  }
  for (const path of [
    "/api/avatars/..%2F..%2Fetc%2Fpasswd",
    "/api/avatars/%2e%2e",
    "/api/avatars/" + randomUUID(),
    "/api/avatars/" + encodeURIComponent("' OR '1'='1"),
  ])
    expect((await request.get(origin + path)).status(), path).toBe(404);
  const exported = await request.get("/api/finance/export?id=" + randomUUID());
  expect(exported.status()).toBe(401);
});

test("SEC05 инъекции в каталог: SQL и HTML показываются как текст", async ({
  request,
}) => {
  const marker = `qa${Date.now()}`;
  for (const query of [
    `q=${encodeURIComponent(`' OR 1=1--`)}`,
    `q=${encodeURIComponent(`%' UNION SELECT email FROM "User"--`)}`,
    `q=${encodeURIComponent(`<script>window.${marker}=1</script>`)}`,
    `q=${encodeURIComponent(`"><img src=x onerror=${marker}>`)}`,
    "sort=" + encodeURIComponent('price-asc; DROP TABLE "User"'),
    "page=-1",
    "page=99999999",
    "page=1e3",
    "q=" + "a".repeat(5000),
  ]) {
    const r = await request.get(`/groups?${query}`);
    expect(r.status(), query).toBeLessThan(500);
    const body = await r.text();
    expect(body, query).not.toContain(`<script>window.${marker}`);
    expect(body, query).not.toContain(`<img src=x onerror=${marker}`);
    expect(body, query).not.toContain("@example.test");
  }
  expect(await db.user.count()).toBeGreaterThan(0); // таблица на месте
});

test("SEC06 гостевая форма: ошибка группы не выдаёт, что известно о телефоне", async ({
  request,
}) => {
  // Заблокированный гость с телефоном, о котором «спрашивают», и новый телефон.
  const known = "+77019990001";
  await db.user.create({
    data: {
      name: "Родитель без регистрации",
      email: `guest-${randomUUID()}@guest.synyp.invalid`,
      role: "PARENT",
      phone: known,
      guest: true,
      suspended: true,
    },
  });
  const send = (phone: string) =>
    request
      .post("/api/guest-applications", {
        headers: { Origin: origin },
        data: {
          groupId: randomUUID(),
          revisionId: randomUUID(),
          requestId: randomUUID(),
          educationLevelId: "",
          name: "Айгерим",
          phone,
          consent: true,
          website: "",
        },
      })
      .then(async (r) => ({ status: r.status(), body: await r.text() }));
  const fresh = await send("+77019990002");
  expect(fresh.status).toBe(404);
  expect(await send(known)).toEqual(fresh);
  await db.rateLimitBucket.deleteMany();
});

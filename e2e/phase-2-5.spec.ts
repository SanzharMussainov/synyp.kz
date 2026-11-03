import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { db } from "../src/lib/db";
import { sendPendingMail } from "../src/modules/notifications/outbox";
import { startServer, stopServer } from "./server";
import { guard } from "./guard";
guard();
const password = "Synthetic-QA-only-password-2026";
const parent = "qa-parent@example.test",
  teacher = "qa-teacher@example.test",
  other = "qa-other-teacher@example.test";
const origin = "http://127.0.0.1:3003";
let groupId = "",
  groupSlug = "";
const sessions = new Map<
  string,
  Awaited<ReturnType<BrowserContext["cookies"]>>
>();
async function login(page: Page, email: string, fresh = false) {
  const cookies = sessions.get(email);
  if (cookies && !fresh) {
    await page.context().addCookies(cookies);
    await page.goto("/account");
    if (page.url().endsWith("/account")) return;
  }
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/account$/);
  sessions.set(email, await page.context().cookies());
}
async function register(page: Page, email: string, role: "PARENT" | "TEACHER") {
  await page.goto("/register");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel(/Пароль/).fill(password);
  await page.getByLabel("Тип аккаунта").selectOption(role);
  if (role === "TEACHER")
    await page
      .getByLabel("Публичное имя")
      .fill("Синтетический QA преподаватель");
  await page.locator('[name="consent"]').check();
  const response = page.waitForResponse((r) =>
    r.url().endsWith("/api/auth/register"),
  );
  await page.getByRole("button", { name: "Создать аккаунт" }).click();
  expect((await response).status()).toBe(200);
}
async function verifyEmail(page: Page, email: string) {
  await sendPendingMail();
  const response = await fetch(
    `http://127.0.0.1:8025/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
  );
  expect(response.ok).toBeTruthy();
  const list = (await response.json()) as { messages: { ID: string }[] };
  expect(list.messages.length).toBeGreaterThan(0);
  const message = (await (
    await fetch(`http://127.0.0.1:8025/api/v1/message/${list.messages[0]!.ID}`)
  ).json()) as { Text: string };
  const link = message.Text.match(
    /http:\/\/127\.0\.0\.1:3003\/verify-email#token=[a-f0-9]+/,
  )?.[0];
  if (!link) throw new Error("В тестовом письме нет ссылки подтверждения.");
  await page.goto(link);
  await page.getByRole("button", { name: "Подтвердить email" }).click();
  await expect(page.getByRole("status")).toContainText("Email подтверждён");
}
async function teachingAction(page: Page, name: string) {
  const response = page.waitForResponse(
    (r) => r.url().endsWith("/api/teaching") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name, exact: true }).click();
  return response;
}
test.beforeAll(async () => {
  await startServer();
});
test.beforeEach(async ({}, info) => {
  if (/^(T02|T03|S01)/.test(info.title)) {
    const group = await db.group.findFirst({
      where: { teacher: { email: teacher }, isDemo: false },
      orderBy: { createdAt: "desc" },
    });
    test.skip(
      !group,
      "BLOCKED: подготовительный UI-сценарий T01 не создал группу.",
    );
    groupId = group!.id;
    groupSlug = group!.slug || "";
  }
});
test.afterAll(async () => {
  await stopServer();
  await db.$disconnect();
});

test("A01 registration parent, email verification, login and logout", async ({
  page,
}) => {
  await register(page, parent, "PARENT");
  await verifyEmail(page, parent);
  await login(page, parent);
  await page.getByRole("button", { name: "Выйти из аккаунта" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/parent");
  await expect(page).toHaveURL(/\/login/);
});
test("A02 registration teachers and duplicate email", async ({ page }) => {
  for (const email of [teacher, other]) {
    await register(page, email, "TEACHER");
    await verifyEmail(page, email);
    await login(page, email);
    await page.getByRole("button", { name: "Выйти из аккаунта" }).click();
    await expect(page).toHaveURL(/\/login$/);
  }
  await register(page, teacher, "TEACHER");
  expect(await db.user.count({ where: { email: teacher } })).toBe(1);
  await login(page, teacher);
});
test("A03 anonymous protection and cross-role pages/API", async ({ page }) => {
  for (const path of ["/account", "/parent", "/teacher", "/admin"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
  }
  await login(page, parent);
  expect((await page.goto("/teacher"))?.status()).toBe(403);
  expect(
    (
      await page.request.post("/api/teaching", {
        headers: { Origin: origin },
        data: { action: "archive", id: crypto.randomUUID(), version: 0 },
      })
    ).status(),
  ).toBe(403);
  await page.context().clearCookies();
  await login(page, teacher);
  expect((await page.goto("/parent"))?.status()).toBe(403);
  expect((await page.goto("/admin"))?.status()).toBe(403);
});
test("A04 profile and session survive actual Next.js restart", async ({
  page,
}) => {
  await login(page, parent);
  await page.getByLabel("Город — необязательно").fill("QA синтетический город");
  await page.getByRole("button", { name: "Сохранить профиль" }).click();
  await expect(page.getByRole("status")).toContainText("Профиль сохранён");
  await startServer();
  await page.goto("/account");
  await expect(page.getByLabel("Город — необязательно")).toHaveValue(
    "QA синтетический город",
  );
  await page.context().clearCookies();
  await login(page, parent, true);
  await expect(page.getByLabel("Город — необязательно")).toHaveValue(
    "QA синтетический город",
  );
});
test("C01 published demo catalog, pagination, detail and seats", async ({
  page,
}) => {
  await page.goto("/groups");
  await expect(page.locator("article")).toHaveCount(6);
  await page.locator('article h3 a[href="/groups/demo-lesson-2"]').click();
  await expect(page.locator("h1")).toContainText("Английский");
  await expect(page.locator("main")).toContainText("Свободно мест: 7 из 8");
  await page.goto("/groups?page=2");
  await expect(page.locator("article")).toHaveCount(5);
  for (const slug of ["demo-lesson-12", "qa-rejected"])
    expect((await page.goto(`/groups/${slug}`))?.status()).toBe(404);
});
for (const [name, values, expected] of [
  ["title search", { q: "первые шаги" }, [1, 2, 3, 4]],
  ["subject search", { q: "Математика" }, [1, 5, 9]],
  ["subject filter", { subject: "demo-python" }, [3, 7, 11]],
  ["level filter", { level: "demo-grade-9" }, [1, 5, 9]],
  ["city filter", { city: "demo-almaty" }, [2, 4, 6, 8, 10]],
  ["format filter", { format: "OFFLINE" }, [2, 4, 6, 8, 10]],
  ["price filter", { minPrice: "13000", maxPrice: "16000" }, [3, 4, 5]],
  ["sort ascending", { sort: "price-asc" }, [1, 2, 3, 4, 5, 6]],
  ["sort descending", { sort: "price-desc" }, [11, 10, 9, 8, 7, 6]],
] as const)
  test(`C02 ${name}`, async ({ page }) => {
    await page.goto("/groups");
    await page.locator("summary").click();
    for (const [key, value] of Object.entries(values)) {
      const control = page.locator(`[name="${key}"]`);
      if (["subject", "level", "city", "format", "sort"].includes(key))
        await control.selectOption(value);
      else await control.fill(value);
    }
    await page.getByRole("button", { name: "Показать занятия" }).click();
    await expect(page.locator("article")).toHaveCount(expected.length);
    const hrefs = await page
      .locator("article h3 a")
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("href")));
    expect(hrefs).toEqual(expected.map((i) => `/groups/demo-lesson-${i}`));
  });
test("T01 create, persist and edit a draft", async ({ page }) => {
  await login(page, teacher);
  await page.goto("/teacher/groups/new");
  await page.locator('[name="title"]').fill("Синтетическая QA группа");
  await page
    .locator('textarea[name="description"]')
    .fill(
      "Синтетическое описание программы для проверки сохранения и редактирования черновика.",
    );
  await page
    .locator('[name="subjectId"]')
    .selectOption({ label: "Математика" });
  await page.locator('[name="startDate"]').fill("2027-02-01");
  await page.locator('[name="monthlyPrice"]').fill("15000");
  await page.locator('[name="capacity"]').fill("3");
  const created = await teachingAction(page, "Сохранить черновик");
  expect(created.status()).toBe(200);
  const body = await created.json();
  groupId = body.id;
  await expect(page).toHaveURL(new RegExp(`/teacher/groups/${groupId}$`));
  await page.reload();
  await expect(page.locator('[name="title"]')).toHaveValue(
    "Синтетическая QA группа",
  );
  await page.locator('[name="title"]').fill("Синтетическая QA группа изменена");
  expect((await teachingAction(page, "Сохранить черновик")).status()).toBe(200);
  await expect(page.locator("h1")).toHaveText(
    "Синтетическая QA группа изменена",
  );
  const g = await db.group.findUniqueOrThrow({ where: { id: groupId } });
  expect(g.slug).toBeTruthy();
  groupSlug = g.slug!;
  expect(g.status).toBe("DRAFT");
  expect(g.publishedRevisionId).toBeNull();
});
test("T02 external seats, capacity validation, submit without publication", async ({
  page,
}) => {
  expect(groupId).not.toBe("");
  await login(page, teacher);
  await page.goto(`/teacher/groups/${groupId}`);
  await page.locator('[name="seats"]').fill("4");
  expect((await teachingAction(page, "Обновить места")).status()).toBe(409);
  expect(
    (await db.group.findUniqueOrThrow({ where: { id: groupId } }))
      .externallyOccupiedSeats,
  ).toBe(0);
  await page.locator('[name="seats"]').fill("2");
  expect((await teachingAction(page, "Обновить места")).status()).toBe(200);
  await page.reload();
  await expect(page.locator('[name="seats"]')).toHaveValue("2");
  expect((await teachingAction(page, "Отправить на модерацию")).status()).toBe(
    200,
  );
  await expect(page.locator("main")).toContainText("На модерации");
  expect((await page.request.get(`/groups/${groupSlug}`)).status()).toBe(404);
});
test("S01 teacher IDOR and parent cannot read or mutate group", async ({
  page,
}) => {
  expect(groupId).not.toBe("");
  for (const [email, status] of [
    [other, 404],
    [parent, 403],
  ] as const) {
    await page.context().clearCookies();
    await login(page, email);
    const r = await page.goto(`/teacher/groups/${groupId}`);
    expect(r?.status()).toBe(status);
    expect(await page.content()).not.toContain(
      "Синтетическая QA группа изменена",
    );
    expect(
      (
        await page.request.post("/api/teaching", {
          headers: { Origin: origin },
          data: { action: "archive", id: groupId, version: 0 },
        })
      ).status(),
    ).toBe(status);
  }
});
test("T03 archive pending group", async ({ page }) => {
  expect(groupId).not.toBe("");
  await login(page, teacher);
  await page.goto(`/teacher/groups/${groupId}`);
  await page.getByRole("button", { name: "В архив", exact: true }).click();
  expect(
    (await teachingAction(page, "Подтвердить архивирование")).status(),
  ).toBe(200);
  await expect(page.locator("main")).toContainText("История группы сохранена");
  expect(
    (await db.group.findUniqueOrThrow({ where: { id: groupId } })).status,
  ).toBe("ARCHIVED");
});
test("P00 demo applications are forbidden, parent cabinet stays empty", async ({
  page,
}) => {
  await login(page, parent);
  await page.goto("/parent");
  expect((await page.goto("/parent/apply/demo-lesson-2"))?.status()).toBe(404);
  const g = await db.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-2" },
  });
  const r = await page.request.post("/api/applications", {
    headers: { Origin: origin },
    data: {
      action: "apply",
      groupId: g.id,
      revisionId: g.publishedRevisionId,
      requestId: crypto.randomUUID(),
      educationLevelId: "",
      contactConsent: true,
    },
  });
  expect(r.status()).toBe(404);
  expect(await db.application.count()).toBe(0);
});
test("S02 public HTML, RSC and API responses do not expose private contacts", async ({
  page,
}) => {
  const secrets = [
    "catalog-fixture@example.test",
    "+70000000000",
    "SYNTHETIC_PRIVATE_NAME",
    "SYNTHETIC_UNREVIEWED_NAME",
    parent,
    teacher,
  ];
  for (const path of [
    "/",
    "/groups",
    "/groups/demo-lesson-2",
    "/teachers/demo-teacher",
  ]) {
    for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
      const r = await page.request.get(path, { headers });
      expect(r.status()).toBe(200);
      const body = await r.text();
      for (const secret of secrets) expect(body).not.toContain(secret);
    }
  }
  for (const path of ["/api/teaching", "/api/applications"]) {
    const r = await page.request.post(path, {
      headers: { Origin: origin },
      data: {},
    });
    expect(r.status()).toBe(401);
    for (const secret of secrets) expect(await r.text()).not.toContain(secret);
  }
});
test("SEO01 unique metadata, canonical and demo indexing exclusion", async ({
  page,
}) => {
  const titles = new Set<string>(),
    descriptions = new Set<string>();
  for (const path of [
    "/",
    "/groups",
    "/groups/demo-lesson-2",
    "/teachers/demo-teacher",
  ]) {
    expect((await page.goto(path))?.status()).toBe(200);
    const title = await page.title();
    expect(title.length).toBeGreaterThan(10);
    titles.add(title);
    const description = await page
      .locator('meta[name="description"]')
      .getAttribute("content");
    expect(description?.length).toBeGreaterThan(20);
    descriptions.add(description!);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      origin + path,
    );
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex/,
    );
  }
  expect(titles.size).toBe(4);
  expect(descriptions.size).toBe(4);
  expect(await (await page.request.get("/robots.txt")).text()).toContain(
    "Disallow: /",
  );
  expect(await (await page.request.get("/sitemap.xml")).text()).not.toContain(
    "<loc>",
  );
});
for (const width of [360, 390, 768, 1440])
  test(`M01 responsive ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/", "/groups", "/groups/demo-lesson-2", "/register"]) {
      await page.goto(path);
      if (path === "/groups") await page.locator("summary").click();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBeTruthy();
      await page.screenshot({
        path: info.outputPath(
          `${path.replaceAll("/", "-") || "home"}-${width}.png`,
        ),
        fullPage: true,
      });
    }
    await login(page, teacher);
    await page.goto("/teacher/groups/new");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBeTruthy();
    await page.screenshot({
      path: info.outputPath(`teacher-${width}.png`),
      fullPage: true,
    });
    await page.context().clearCookies();
    await login(page, parent);
    await page.goto("/parent");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBeTruthy();
  });
test("SEO02 non-demo robots/sitemap and anonymous crawler", async ({
  page,
}) => {
  await startServer(false);
  try {
    const robots = await (await page.request.get("/robots.txt")).text();
    expect(robots).toContain("Disallow: /admin");
    expect(robots).toContain("Sitemap:");
    const sitemap = await (await page.request.get("/sitemap.xml")).text();
    expect(sitemap).toContain(`<loc>${origin}/</loc>`);
    for (const forbidden of [
      "/teacher",
      "/parent",
      "/admin",
      "demo-lesson",
      "qa-rejected",
      groupSlug,
    ])
      if (forbidden) expect(sitemap).not.toContain(forbidden);
    expect(
      (
        await page.request.get("/", { headers: { "User-Agent": "Googlebot" } })
      ).status(),
    ).toBe(200);
    expect(
      (
        await page.request.get("/groups", {
          headers: { "User-Agent": "Googlebot" },
        })
      ).status(),
    ).toBe(200);
  } finally {
    await startServer();
  }
});
for (const scenario of [
  "T04 pause/resume a newly published teacher group",
  "P01 submit application and display in parent cabinet",
  "P02 cancel pending application",
  "P03 prevent duplicate active application",
  "P04 hide contacts on pending real application including IDOR",
  "P05 approve application and reveal contacts only to parties",
  "P06 seats decrease and concurrent approvals cannot overfill",
  "P07 cancellation confirmation and contacts hidden after participation",
  "SEO03 real approved group appears in sitemap after moderation",
])
  test(scenario, () => {
    test.skip(
      true,
      "BLOCKED: отсутствует административная модерация этапа 6. Демо-защита не обходится, одобрение через SQL не подделывается.",
    );
  });

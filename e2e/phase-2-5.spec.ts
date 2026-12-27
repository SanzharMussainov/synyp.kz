import { totp } from "../src/modules/auth/totp";
import { test, expect, type Page, type BrowserContext } from "./test";
import { db } from "../src/lib/db";
import { kk } from "../src/i18n/kk";
import { kkClient } from "../src/i18n/kk/client";
import { sendPendingMail } from "../src/modules/notifications/outbox";
import { startServer, stopServer } from "./server";
import { restoreAvatarRuntime } from "./avatar-volume";
import { guard } from "./guard";
import { operatorEnroll } from "../tests/mfa-helper";
import {
  confirmPendingReviews,
  confirmPendingStatementIssues,
  confirmPendingTransfers,
  confirmPendingWeekRevisions,
} from "../tests/review-confirm-helper";
guard();
const password = "Synthetic-QA-only-password-2026";
const parent = "qa-parent@example.test",
  teacher = "qa-teacher@example.test",
  other = "qa-other-teacher@example.test";
const origin = "http://127.0.0.1:3003";
let groupId = "",
  groupSlug = "";
// WebKit в Playwright для Windows отдаёт SameSite=Lax как "None" даже для ответа
// пустого сервера; метку там не прочитать, её проверяют Chromium и Firefox.
const sameSiteReadable = (browser: string) =>
  browser !== "webkit" || process.platform !== "win32";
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
  // После входа — кабинет роли; администратор сначала подтверждает второй фактор.
  await expect(page).toHaveURL(/\/(parent|teacher|account\/mfa)$/);
  sessions.set(email, await page.context().cookies());
  await page.goto("/account");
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
    (r) =>
      r.url().endsWith("/api/teaching") &&
      r.request().method() === "POST" &&
      (name !== "Отправить на проверку" ||
        r.request().postDataJSON().action === "submit"),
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
  browserName,
}) => {
  await register(page, parent, "PARENT");
  await verifyEmail(page, parent);
  await login(page, parent);
  const authCookies = (await page.context().cookies()).filter((c) =>
    c.name.includes("session_token"),
  );
  expect(authCookies.length).toBeGreaterThan(0);
  for (const c of authCookies) {
    expect(c.httpOnly).toBe(true);
    if (sameSiteReadable(browserName)) expect(c.sameSite).toBe("Lax");
  }
  await page.getByRole("button", { name: "Выйти из аккаунта" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/parent");
  await expect(page).toHaveURL(/\/login/);
});
test("A02 registration teachers and duplicate email", async ({
  page,
  browserName,
}) => {
  for (const email of [teacher, other]) {
    await register(page, email, "TEACHER");
    await verifyEmail(page, email);
    await login(page, email);
    const authCookies = (await page.context().cookies()).filter((c) =>
      c.name.includes("session_token"),
    );
    expect(authCookies.length).toBeGreaterThan(0);
    for (const c of authCookies) {
      expect(c.httpOnly).toBe(true);
      if (sameSiteReadable(browserName)) expect(c.sameSite).toBe("Lax");
    }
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
test("A05 login returns to the requested page", async ({ page }) => {
  // Отдельный аккаунт: вход ограничен пятью попытками за 15 минут на email,
  // а аккаунты основного сценария входят много раз.
  const email = "return-path-teacher@example.test";
  await register(page, email, "TEACHER");
  await verifyEmail(page, email);
  await page.goto("/teacher/applications?filter=new");
  await expect(page).toHaveURL(
    /\/login\?next=%2Fteacher%2Fapplications%3Ffilter%3Dnew$/,
  );
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/teacher\/applications\?filter=new$/);
  await expect(
    page.getByRole("link", { name: "Новые", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page
      .getByRole("navigation", { name: "Кабинет преподавателя" })
      .getByRole("link", { name: "Заявки и ученики" }),
  ).toHaveAttribute("aria-current", "page");
  // Адрес возврата на другой сайт игнорируется.
  await page.context().clearCookies();
  await page.goto("/login?next=//example.test/");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(origin + "/teacher");
  await page.context().clearCookies();
});
test("A04 profile and session survive actual Next.js restart", async ({
  page,
}) => {
  await login(page, parent);
  await page.getByLabel("Контактный телефон / WhatsApp").fill("+77000000001");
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
    await page.locator("main summary").click();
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
  await page.goto("/account");
  await page.getByLabel("Контактный телефон / WhatsApp").fill("+77000000002");
  await page.getByRole("button", { name: "Сохранить профиль" }).click();
  await expect(page.getByRole("status")).toContainText("Профиль сохранён");
  await login(page, teacher);
  await page.goto("/teacher/groups/new");
  await page.getByRole("combobox", { name: "Предмет", exact: true }).click();
  await page.getByLabel("Поиск: Предмет", { exact: true }).press("ArrowDown");
  await expect(
    page.getByLabel("Поиск: Предмет", { exact: true }),
  ).toHaveAttribute(
    "aria-activedescendant",
    (await page
      .getByRole("listbox")
      .getByRole("option")
      .nth(1)
      .getAttribute("id"))!,
  );
  await expect(
    page
      .getByRole("listbox")
      .getByRole("option", { name: "Математика", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Поиск: Предмет", { exact: true }).fill("pYtHoN");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(1);
  await expect(page.getByRole("listbox").getByRole("option")).toHaveText(
    "Python",
  );
  await page.getByLabel("Поиск: Предмет", { exact: true }).press("Escape");
  await page.locator('[name="title"]').fill("Синтетическая QA группа");
  await page
    .locator('textarea[name="description"]')
    .fill(
      "Синтетическое описание программы для проверки сохранения и редактирования черновика.",
    );
  await page.getByRole("combobox", { name: "Предмет", exact: true }).click();
  await page
    .getByRole("listbox")
    .getByRole("option", { name: "Математика", exact: true })
    .click();
  await page.locator('[name="startDate"]').fill("2027-02-01");
  await page.locator('[name="lessonPrice"]').fill("3000");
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
  expect((await teachingAction(page, "Отправить на проверку")).status()).toBe(
    200,
  );
  await expect(page.locator("main")).toContainText("На проверке");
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
test("SEC-XSS сохранённая HTML-разметка показана как текст", async ({
  page,
}) => {
  await page.goto("/groups/demo-lesson-2");
  await expect(page.getByText(/Синтетическая проверка <img/)).toBeVisible();
  expect(await page.locator("#qa-xss").count()).toBe(0);
  expect(await page.locator("html").getAttribute("data-qa-xss")).toBeNull();
});
test("S02 public HTML, RSC and API responses do not expose private contacts", async ({
  page,
}) => {
  const secrets = [
    "catalog-fixture@example.test",
    "+77000000000",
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
    // С metadataBase Next.js пишет адрес главной без завершающего слеша — это тот же
    // адрес (https://synyp.kz и https://synyp.kz/ равны).
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      path === "/" ? origin : origin + path,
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
      if (path === "/groups") await page.locator("main summary").click();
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
// Всё, что появляется с движением (globals.css, классы motion-*), в итоге стоит на
// месте: видно полностью, без сдвига и размытия.
const notInPlace = (page: Page) =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        ".motion-word, .hero-mark, .motion-rise, .motion-focus, .motion-reveal, .motion-cascade > *, .motion-tilt",
      ),
    ]
      .filter((e) => {
        const s = getComputedStyle(e);
        return (
          s.opacity !== "1" ||
          s.filter !== "none" ||
          !/^(none|0px( 0px)*)$/.test(s.translate) ||
          !new DOMMatrix(s.transform === "none" ? undefined : s.transform)
            .isIdentity
        );
      })
      .map((e) => `${e.tagName}.${e.className}`),
  );
test("M04 цветной свет лежит под содержимым, а в шапке выделен открытый раздел", async ({
  page,
}) => {
  const current = page.locator("header nav a[aria-current]:visible");
  for (const [path, section] of [
    ["/", null],
    ["/groups?trial=1", "Каталог занятий"],
    ["/groups/demo-lesson-2", "Каталог занятий"],
    ["/for-teachers", "Преподавателям"],
  ] as const) {
    await page.goto(path);
    // Свой слой у предка поднимает свет (z-index −1) над следующими блоками.
    const layers = await page.evaluate(() =>
      [...document.querySelectorAll(".soft-light")].flatMap((light) => {
        const found: string[] = [];
        for (
          let e = light.parentElement;
          e && e !== document.body;
          e = e.parentElement
        ) {
          const s = getComputedStyle(e);
          if (
            s.isolation !== "auto" ||
            s.zIndex !== "auto" ||
            s.transform !== "none" ||
            s.filter !== "none" ||
            s.opacity !== "1"
          )
            found.push(`${e.tagName}.${e.className}`);
        }
        return found;
      }),
    );
    expect(await page.locator(".soft-light").count()).toBeGreaterThan(0);
    expect(layers).toEqual([]);
    if (section) await expect(current).toHaveText([section]);
    else await expect(current).toHaveCount(0);
  }
});
test("M05 поля на телефоне не мельче 16px: Safari на айфоне не увеличивает страницу", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const small = () =>
    page
      .locator("input, select, textarea")
      .evaluateAll((fields) =>
        fields
          .filter(
            (f) =>
              !["checkbox", "radio", "hidden", "file"].includes(
                (f as HTMLInputElement).type,
              ) && parseFloat(getComputedStyle(f).fontSize) < 16,
          )
          .map((f) => (f as HTMLInputElement).name || f.id || f.tagName),
      );
  for (const path of ["/", "/groups", "/login", "/register"]) {
    await page.goto(path);
    expect(await small(), path).toEqual([]);
  }
  await login(page, teacher);
  for (const path of ["/account", "/teacher", "/teacher/groups/new"]) {
    await page.goto(path);
    expect(await small(), path).toEqual([]);
  }
});
test("M02 «уменьшить движение»: страницы видны сразу, без анимаций", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const path of [
    "/",
    "/groups",
    "/groups/demo-lesson-2",
    "/for-teachers",
    "/kk",
  ]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    expect(await notInPlace(page)).toEqual([]);
  }
});
test("M03 анимации кончаются: у конца страницы ничего не остаётся полупрозрачным", async ({
  page,
}) => {
  for (const path of ["/", "/for-teachers", "/kk/groups"]) {
    await page.goto(path);
    expect(
      await page.evaluate(() => document.getAnimations().length),
    ).toBeGreaterThan(0);
    // Наклонённая сцена шире страницы не делает: ширина без полосы прокрутки.
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
    // Появление при прокрутке привязано к положению блока: внизу страницы оно
    // закончено у всех блоков, включая последний.
    await page.evaluate(() =>
      window.scrollTo(0, document.documentElement.scrollHeight),
    );
    await expect.poll(() => notInPlace(page)).toEqual([]);
  }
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
// TOTP key of the synthetic administrator, enrolled by the operator in T04. Declaration
// decisions requested in the panel are confirmed with it on the trusted path
// (migration 202611110001, scripts/finance-admin.ts).
let adminTotp = "";
const confirmDeclarations = async () => {
  const batch = await confirmPendingReviews({
    email: adminEmail,
    secret: adminTotp,
  });
  expect(batch).toBeTruthy();
};
// Week revisions requested in the panel are confirmed the same way (migration 202611130003).
const confirmRevisions = async () => {
  const batch = await confirmPendingWeekRevisions({
    email: adminEmail,
    secret: adminTotp,
  });
  expect(batch).toBeTruthy();
};
// Statements requested in the panel are calculated by the trusted tool, checked line by
// line by the database and issued with a TOTP code (migration 202611130004).
const confirmIssues = async () => {
  const batch = await confirmPendingStatementIssues({
    email: adminEmail,
    secret: adminTotp,
  });
  expect(batch).toBeTruthy();
};
// Bank receipts requested in the panel are confirmed the same way (migration 202611130001).
const confirmReceipts = async () => {
  const batch = await confirmPendingTransfers({
    email: adminEmail,
    secret: adminTotp,
  });
  expect(batch).toBeTruthy();
};
const adminEmail = "qa-admin@example.test",
  secondParent = "qa-second-parent@example.test";
let liveId = "",
  liveSlug = "",
  applicationId = "",
  secondApplicationId = "";
async function adminAction(
  page: Page,
  label: string,
  reason = "APPROVED_CONTENT",
) {
  const form = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: label, exact: true }) });
  if (await form.locator('[name="reason"]').count())
    await form.locator('[name="reason"]').selectOption(reason);
  await form.getByRole("checkbox").check();
  const response = page.waitForResponse(
    (r) => r.url().endsWith("/api/admin") && r.request().method() === "POST",
  );
  await form.getByRole("button", { name: label, exact: true }).click();
  const r = await response;
  expect(r.status()).toBe(200);
  await expect
    .poll(
      async () =>
        (await form.count()) === 0 ||
        (await form.getByRole("status").textContent()) ===
          "Действие выполнено.",
    )
    .toBe(true);
}
async function apply(page: Page) {
  await page.goto(`/parent/apply/${liveSlug}`);
  await page.locator('[name="consent"]').check();
  const response = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/applications") && r.request().method() === "POST",
  );
  await page
    .getByRole("button", { name: "Отправить заявку", exact: true })
    .click();
  const r = await response;
  expect(r.status()).toBe(200);
  const body = await r.json();
  await expect(page).toHaveURL(new RegExp(`/parent/applications/${body.id}$`));
  return body.id as string;
}
async function applicationAction(page: Page, label: string, reason?: string) {
  if (reason)
    await page
      .getByLabel("Причина для отмены, отклонения или завершения")
      .selectOption(reason);
  await page.getByRole("button", { name: label, exact: true }).click();
  const response = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/applications") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Подтвердить", exact: true }).click();
  return response;
}
test("T04 publish through admin UI then pause/resume a real group", async ({
  page,
}) => {
  await startServer(false);
  await verifyEmail(page, adminEmail);
  await login(page, adminEmail);
  await page.goto("/admin?section=taxonomy");
  for (const route of ["/api/admin", "/api/finance"])
    expect(
      (
        await page.request.post(route, {
          headers: { Origin: origin },
          data: {},
        })
      ).status(),
    ).toBe(403);
  await expect(page).toHaveURL(/account\/mfa/);
  // Enrolment is an operator action (migration 202611090002): the page reports that no
  // factor exists and never shows a secret. The operator enrols a synthetic key.
  await page
    .getByRole("button", { name: "Настроить или подтвердить второй фактор" })
    .click();
  await expect(page.getByText("ещё не настроен")).toBeVisible();
  const { secret } = await operatorEnroll(
    (await db.user.findUniqueOrThrow({ where: { email: adminEmail } })).id,
  );
  adminTotp = secret;
  await page.reload();
  await page
    .getByRole("button", { name: "Настроить или подтвердить второй фактор" })
    .click();
  await page
    .getByLabel("Код приложения или резервный код")
    .fill(totp(secret, Math.floor(Date.now() / 30000)));
  await page.getByRole("button", { name: "Проверить код" }).click();
  await expect(
    page.getByRole("link", { name: "Открыть панель администратора" }),
  ).toBeVisible();
  await page.goto("/admin?section=taxonomy");
  await adminAction(page, "Заполнить базовые справочники");
  await page.context().clearCookies();
  await register(page, secondParent, "PARENT");
  await verifyEmail(page, secondParent);
  await login(page, secondParent);
  await page.getByLabel("Контактный телефон / WhatsApp").fill("+77000000003");
  await page.getByRole("button", { name: "Сохранить профиль" }).click();
  await expect(page.getByRole("status")).toContainText("Профиль сохранён");
  await login(page, teacher);
  await page.goto("/teacher");
  await page
    .locator('[name="displayName"]')
    .fill("Проверенный QA преподаватель");
  await page
    .locator('[name="biography"]')
    .fill(
      "Синтетическая биография преподавателя для полного пользовательского сценария с модерацией.",
    );
  expect(
    (await teachingAction(page, "Сохранить черновик профиля")).status(),
  ).toBe(200);
  await expect(
    page.getByRole("button", {
      name: "Отправить сохранённый профиль на проверку",
    }),
  ).toBeVisible();
  expect(
    (
      await teachingAction(page, "Отправить сохранённый профиль на проверку")
    ).status(),
  ).toBe(200);
  await page.goto("/teacher/groups/new");
  await page.locator('[name="title"]').fill("Живая синтетическая QA группа");
  await page
    .locator('textarea[name="description"]')
    .fill(
      "Синтетическая программа для проверки публикации, заявок и реального обмена контактами в тестовой среде.",
    );
  await page.getByRole("combobox", { name: "Предмет", exact: true }).click();
  await page
    .getByRole("listbox")
    .getByRole("option", { name: "Математика", exact: true })
    .click();
  await page.locator('[name="startDate"]').fill("2027-03-01");
  await page.locator('[name="monthlyPrice"]').fill("15000");
  await page.locator('[name="lessonPrice"]').fill("3000");
  await page.locator('[name="capacity"]').fill("1");
  const created = await teachingAction(page, "Сохранить черновик");
  expect(created.status()).toBe(200);
  liveId = (await created.json()).id;
  await expect(page).toHaveURL(new RegExp(`/teacher/groups/${liveId}$`));
  expect((await teachingAction(page, "Отправить на проверку")).status()).toBe(
    200,
  );
  liveSlug = (await db.group.findUniqueOrThrow({ where: { id: liveId } }))
    .slug!;
  expect((await page.request.get(`/groups/${liveSlug}`)).status()).toBe(404);
  await page.context().clearCookies();
  await login(page, adminEmail);
  await page.goto("/admin?section=profiles");
  await adminAction(page, "Одобрить профиль");
  await page.goto("/admin?section=groups");
  await adminAction(page, "Одобрить группу");
  expect((await page.request.get(`/groups/${liveSlug}`)).status()).toBe(200);
  await page.context().clearCookies();
  await login(page, teacher);
  await page.goto(`/teacher/groups/${liveId}`);
  expect((await teachingAction(page, "Приостановить набор")).status()).toBe(
    200,
  );
  await expect(
    page.getByRole("button", { name: "Возобновить одобренную версию" }),
  ).toBeVisible();
  expect((await page.request.get(`/groups/${liveSlug}`)).status()).toBe(404);
  expect(
    (await teachingAction(page, "Возобновить одобренную версию")).status(),
  ).toBe(200);
  await expect(
    page.getByRole("button", { name: "Приостановить набор" }),
  ).toBeVisible();
  expect((await page.request.get(`/groups/${liveSlug}`)).status()).toBe(200);
  await page
    .getByRole("link", { name: "Изменить группу", exact: true })
    .click();
  const originalRevision = (
    await db.group.findUniqueOrThrow({ where: { id: liveId } })
  ).publishedRevisionId;
  const updatedDescription =
    "Обновлённая программа для проверки новой редакции опубликованной группы и согласования изменений преподавателя.";
  await page.locator('textarea[name="description"]').fill(updatedDescription);
  expect((await teachingAction(page, "Отправить на проверку")).status()).toBe(
    200,
  );
  expect(
    (await db.group.findUniqueOrThrow({ where: { id: liveId } }))
      .publishedRevisionId,
  ).toBe(originalRevision);
  expect(
    await (await page.request.get(`/groups/${liveSlug}`)).text(),
  ).not.toContain(updatedDescription);
  await login(page, adminEmail);
  await page.goto("/admin?section=groups");
  await expect(
    page.getByRole("heading", { name: "Изменения опубликованной группы" }),
  ).toBeVisible();
  await expect(page.locator("main")).toContainText("Было:");
  await expect(page.locator("main")).toContainText("Стало:");
  await adminAction(page, "Одобрить группу");
  expect(
    (await db.group.findUniqueOrThrow({ where: { id: liveId } }))
      .publishedRevisionId,
  ).not.toBe(originalRevision);
  expect(
    await (await page.request.get(`/groups/${liveSlug}`)).text(),
  ).toContain(updatedDescription);
});
test("SEO03 real UI-approved publication appears in sitemap", async ({
  page,
}) => {
  expect(liveSlug).not.toBe("");
  const xml = await (await page.request.get("/sitemap.xml")).text();
  expect(xml).toContain(`<loc>${origin}/groups/${liveSlug}</loc>`);
  expect(xml).not.toContain("demo-lesson");
  await page.goto(`/groups/${liveSlug}`);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "index, follow",
  );
});
test("P01 parent finds published group, submits application and sees cabinet entry", async ({
  page,
}) => {
  await login(page, parent);
  await page.goto("/groups");
  await page.locator("main summary").click();
  await page.locator('[name="q"]').fill("Живая синтетическая");
  await page.getByRole("button", { name: "Показать занятия" }).click();
  await page.locator(`article h3 a[href="/groups/${liveSlug}"]`).click();
  await page.getByRole("link", { name: "Подать заявку", exact: true }).click();
  applicationId = await apply(page);
  await page.goto("/parent");
  await expect(
    page.locator(`a[href="/parent/applications/${applicationId}"]`).first(),
  ).toBeVisible();
  await page.context().clearCookies();
  await login(page, secondParent);
  secondApplicationId = await apply(page);
});
test("P03 duplicate pending application is rejected without new row", async ({
  page,
}) => {
  await login(page, parent);
  const g = await db.group.findUniqueOrThrow({ where: { id: liveId } });
  const r = await page.request.post("/api/applications", {
    headers: { Origin: origin },
    data: {
      action: "apply",
      groupId: liveId,
      revisionId: g.publishedRevisionId,
      requestId: crypto.randomUUID(),
      educationLevelId: "",
      contactConsent: true,
    },
  });
  expect(r.status()).toBe(409);
  expect(
    await db.application.count({
      where: {
        relationship: { groupId: liveId, parent: { email: parent } },
        status: "PENDING",
      },
    }),
  ).toBe(1);
});
test("P04 pending contacts absent from HTML/RSC and foreign IDs denied", async ({
  page,
}) => {
  await login(page, parent);
  for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
    const r = await page.request.get(`/parent/applications/${applicationId}`, {
      headers,
    });
    expect(r.status()).toBe(200);
    expect(await r.text()).not.toContain(teacher);
  }
  await page.context().clearCookies();
  await login(page, secondParent);
  expect(
    (await page.goto(`/parent/applications/${applicationId}`))?.status(),
  ).toBe(404);
  await page.context().clearCookies();
  await login(page, other);
  expect(
    (await page.goto(`/teacher/applications/${applicationId}`))?.status(),
  ).toBe(404);
});
test("P02 cancel pending application then submit a fresh application", async ({
  page,
}) => {
  await login(page, parent);
  await page.goto(`/parent/applications/${applicationId}`);
  expect((await applicationAction(page, "Отменить заявку")).status()).toBe(200);
  await expect(page.locator("main")).toContainText("Отменена родителем");
  const old = applicationId;
  applicationId = await apply(page);
  expect(applicationId).not.toBe(old);
});
test("P05 teacher approves, contacts open, seat decreases and data survive restart", async ({
  page,
}) => {
  await login(page, teacher);
  await page.goto(`/teacher/applications/${applicationId}`);
  expect(await page.content()).not.toContain(parent);
  expect(
    (await applicationAction(page, "Одобрить и выделить место")).status(),
  ).toBe(200);
  await expect(page.locator("main")).toContainText(parent);
  await page.context().clearCookies();
  await login(page, parent);
  await page.goto(`/parent/applications/${applicationId}`);
  await expect(page.locator("main")).toContainText(teacher);
  await page.goto(`/groups/${liveSlug}`);
  await expect(page.locator("main")).toContainText("Свободно мест: 0 из 1");
  expect(await page.content()).not.toContain(teacher);
  await startServer(false);
  await page.goto(`/parent/applications/${applicationId}`);
  await expect(page.locator("main")).toContainText("Участие активно");
  await expect(page.locator("main")).toContainText(teacher);
  const g = await db.group.findUniqueOrThrow({ where: { id: liveId } });
  expect(
    (
      await page.request.post("/api/applications", {
        headers: { Origin: origin },
        data: {
          action: "apply",
          groupId: liveId,
          revisionId: g.publishedRevisionId,
          requestId: crypto.randomUUID(),
          educationLevelId: "",
          contactConsent: true,
        },
      })
    ).status(),
  ).toBe(409);
  expect(
    await db.enrollment.count({
      where: { relationship: { groupId: liveId }, status: "ACTIVE" },
    }),
  ).toBe(1);
});
test("P06 second approval cannot overfill the last seat", async ({ page }) => {
  await login(page, teacher);
  await page.goto(`/teacher/applications/${applicationId}`);
  await page.getByLabel("Запланированное первое занятие").fill("2027-03-02");
  const planned = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/applications") &&
      r.request().postDataJSON()?.action === "plan-first-lesson",
  );
  await page.getByRole("button", { name: "Сохранить дату занятия" }).click();
  expect((await planned).status()).toBe(200);
  await expect(page.locator("main")).toContainText(
    "Первое занятие запланировано",
  );
  await page.goto(`/teacher/applications/${secondApplicationId}`);
  expect(
    (await applicationAction(page, "Одобрить и выделить место")).status(),
  ).toBe(409);
  await expect(page.getByRole("status")).toContainText(
    "Последнее место уже занято",
  );
  expect(
    await db.enrollment.count({
      where: { relationship: { groupId: liveId }, status: "ACTIVE" },
    }),
  ).toBe(1);
  await page.goto(`/groups/${liveSlug}`);
  await expect(page.locator("main")).toContainText("Свободно мест: 0 из 1");
});
test("P07 cancellation retains seat until teacher confirmation then hides contacts", async ({
  page,
}) => {
  await login(page, parent);
  await page.goto(`/parent/applications/${applicationId}`);
  expect(
    (
      await applicationAction(
        page,
        "Запросить отмену участия",
        "SCHEDULE_CHANGED",
      )
    ).status(),
  ).toBe(200);
  await expect(page.locator("main")).toContainText("Запрошена отмена участия");
  await expect(page.locator("main")).toContainText(teacher);
  await page.goto(`/groups/${liveSlug}`);
  await expect(page.locator("main")).toContainText("Свободно мест: 0 из 1");
  await page.context().clearCookies();
  await login(page, teacher);
  await page.goto(`/teacher/applications/${applicationId}`);
  expect(
    (
      await applicationAction(
        page,
        "Подтвердить отмену и освободить место",
        "NO_LONGER_NEEDED",
      )
    ).status(),
  ).toBe(200);
  await expect(page.locator("main")).toContainText("Участие отменено");
  // router.refresh updates visible content, but original, previously authorised
  // hydration scripts remain in the document. Check UI and fresh server payloads.
  await expect(page.locator("main")).not.toContainText(parent);
  for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
    const response = await page.request.get(
      `/teacher/applications/${applicationId}`,
      { headers },
    );
    expect(response.status()).toBe(200);
    expect(await response.text()).not.toContain(parent);
  }
  await page.reload();
  expect(await page.content()).not.toContain(parent);
  await page.context().clearCookies();
  await login(page, parent);
  await page.goto(`/parent/applications/${applicationId}`);
  expect(await page.content()).not.toContain(teacher);
  await page.goto(`/groups/${liveSlug}`);
  await expect(page.locator("main")).toContainText("Свободно мест: 1 из 1");
});
test("P08 регистрация со страницы группы возвращает к заявке, преподаватель видит новые заявки", async ({
  page,
}) => {
  const email = "qa-return-parent@example.test";
  await page.goto(`/groups/${liveSlug}`);
  await page.getByRole("link", { name: "Создать аккаунт родителя" }).click();
  await expect(page).toHaveURL(/\/register\?next=/);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel(/Пароль/).fill(password);
  await page.locator('[name="consent"]').check();
  const registered = page.waitForResponse((r) =>
    r.url().endsWith("/api/auth/register"),
  );
  await page.getByRole("button", { name: "Создать аккаунт" }).click();
  expect((await registered).status()).toBe(200);
  await sendPendingMail();
  const list = (await (
    await fetch(
      `http://127.0.0.1:8025/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
    )
  ).json()) as { messages: { ID: string }[] };
  const message = (await (
    await fetch(`http://127.0.0.1:8025/api/v1/message/${list.messages[0]!.ID}`)
  ).json()) as { Text: string };
  const link = message.Text.match(
    /http:\/\/127\.0\.0\.1:3003\/verify-email\?next=\S+#token=[a-f0-9]+/,
  )?.[0];
  expect(link).toBeTruthy();
  await page.goto(link!);
  await page.getByRole("button", { name: "Подтвердить email" }).click();
  await page.getByRole("link", { name: "Войти и подать заявку" }).click();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/parent/apply/${liveSlug}$`));
  await expect(
    page.getByRole("button", { name: "Отправить заявку", exact: true }),
  ).toBeVisible();
  // Заявка второго родителя (P01) ещё без ответа: её видно на главной кабинета.
  await page.context().clearCookies();
  await login(page, teacher);
  await page.goto("/teacher");
  const waiting = page.getByRole("region", { name: "Новые заявки" });
  await expect(waiting).toContainText(/ждёт ответа|ждут ответа/);
  await waiting.getByRole("link", { name: "Посмотреть заявки" }).click();
  await expect(page).toHaveURL(/\/teacher\/applications\?filter=new$/);
});
test("ADM01 ordinary users cannot call any admin command or read admin pages", async ({
  page,
}) => {
  for (const email of [parent, teacher]) {
    await page.context().clearCookies();
    await login(page, email);
    for (const section of [
      "groups",
      "profiles",
      "taxonomy",
      "users",
      "deletions",
      "audit",
    ])
      expect((await page.goto(`/admin?section=${section}`))?.status()).toBe(
        403,
      );
    for (const action of [
      "review",
      "user-status",
      "deletion",
      "taxonomy-save",
      "taxonomy-delete",
      "seed-taxonomies",
    ])
      expect(
        (
          await page.request.post("/api/admin", {
            headers: { Origin: origin },
            data: { action },
          })
        ).status(),
      ).toBe(403);
  }
});
test("ADM02 deletion queue, user blocking and audit through admin UI", async ({
  page,
}, info) => {
  await login(page, secondParent);
  await page.goto("/account");
  await page.getByLabel("Подтверждаю запрос удаления своего аккаунта").check();
  await page.getByRole("button", { name: "Запросить удаление" }).click();
  await expect(page.locator("main")).toContainText(
    "Запрос удаления зарегистрирован",
  );
  await page.context().clearCookies();
  await login(page, adminEmail);
  await page.goto("/admin?section=deletions");
  await adminAction(page, "Принять в обработку", "RETENTION_PENDING");
  await expect(page.locator("main")).toContainText("Принят в обработку");
  await page.goto("/admin?section=users");
  await page.getByLabel("Поиск пользователей").fill(secondParent.toUpperCase());
  await page.getByRole("button", { name: "Найти", exact: true }).click();
  await expect(page.locator("article")).toHaveCount(1);
  const article = page.locator("article").filter({ hasText: secondParent });
  const form = article.locator("form");
  await form.locator('[name="reason"]').selectOption("POLICY_VIOLATION");
  await form.getByRole("checkbox").check();
  const response = page.waitForResponse(
    (r) => r.url().endsWith("/api/admin") && r.request().method() === "POST",
  );
  await form
    .getByRole("button", { name: "Заблокировать", exact: true })
    .click();
  expect((await response).status()).toBe(200);
  await expect(article).toContainText("Заблокирован");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page.screenshot({
    path: info.outputPath("admin-mobile.png"),
    fullPage: true,
  });
  await page.goto("/admin?section=audit");
  await expect(page.locator("main")).toContainText("admin.user-status");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /noindex/,
  );
});

test("FIN01 декларация → проверка → ведомость → подтверждение перевода и кредит", async ({
  page,
}) => {
  // Several trusted confirmations wait for distinct real TOTP steps.
  test.setTimeout(300000);
  async function submit(
    label: string,
    fields: Record<string, string> = {},
    expectedStatus = 200,
    scope = page.locator("main"),
  ) {
    const button = scope.getByRole("button", { name: label, exact: true });
    const form = scope
      .locator("form")
      .filter({ has: page.getByRole("button", { name: label, exact: true }) });
    for (const [name, value] of Object.entries(fields)) {
      const field = form.locator('[name="' + name + '"]');
      if (name === "enrollmentId") await field.selectOption({ index: 1 });
      else if (name === "status" || name === "priceBasis" || name === "reason")
        await field.selectOption(value);
      else await field.fill(value);
    }
    await form.getByRole("checkbox").check();
    const response = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" && r.url().endsWith("/api/finance"),
    );
    await button.click();
    expect((await response).status()).toBe(expectedStatus);
  }
  const owner = await db.user.findUniqueOrThrow({
    where: { email: teacher },
    select: { id: true },
  });
  const adminPath = "/admin/finance?teacher=" + owner.id;
  await login(page, teacher);
  await page.goto("/teacher/finance");
  // Move only the synthetic enrollment's dates so seven calendar days elapse without a week-long browser run.
  await db.enrollment.updateMany({
    where: { relationship: { groupId: liveId } },
    data: { startedAt: new Date("2026-01-01T00:00:00Z") },
  });
  for (const localDate of ["2026-01-10", "2026-01-12", "2026-01-14"]) {
    await page.reload();
    await submit("Записать занятие", {
      enrollmentId: "first",
      priceBasis: "ENROLLMENT_TERMS",
      localDate,
      startTime: "10:00",
      amountKzt: "3000",
      status: "PAID",
    });
  }
  // До проверки: сумма недели предварительная, занятий с подтверждённой оплатой ещё нет.
  await page.reload();
  const own = page.locator("main");
  await expect(own).toContainText(
    /Занятий с подтверждённой оплатой за первую неделю: 0\..*предварительно 9\s000,00/,
  );
  await expect(own).not.toContainText("Учеников с сайта пока нет");
  // Заявки без зачисления не превращаются в безымянных учеников.
  expect(
    await db.parentGroupRelationship.count({
      where: { group: { teacherId: owner.id }, enrollments: { none: {} } },
    }),
  ).toBeGreaterThan(0);
  await expect(own).not.toContainText("Родитель · Группа");
  await login(page, adminEmail);
  await page.goto(adminPath);
  for (let i = 0; i < 3; i++) {
    await submit(
      "Подтвердить декларацию",
      {},
      200,
      page
        .locator("[data-event-id]")
        .filter({
          has: page.getByRole("button", {
            name: "Подтвердить декларацию",
            exact: true,
          }),
        })
        .first(),
    );
    await page.reload();
  }
  // The panel only requested the three decisions; the administrator confirms the
  // batch on the trusted path with one TOTP code bound to the displayed snapshots.
  await expect(page.getByTestId("review-pending")).toHaveCount(3);
  await confirmDeclarations();
  await page.reload();
  await submit("Выпустить ведомость", { billingMonth: "2027-02" });
  // The panel only requested the statement: nothing is issued until the trusted path
  // confirms the calculated lines with a TOTP code.
  await page.reload();
  await expect(page.getByTestId("statement-issue-pending")).toHaveCount(1);
  expect(
    await db.financeStatement.count({ where: { teacherId: owner.id } }),
  ).toBe(0);
  await confirmIssues();
  await login(page, teacher);
  await page.goto("/teacher/finance");
  const bill = page.locator("[data-statement-id]");
  await expect(bill.locator("strong").first()).toHaveText("9 000,00 ₸");
  // How to pay: the amount and the payment purpose with the code of this statement.
  const steps = bill.getByTestId("payment-steps");
  const code = (await bill.getAttribute("data-statement-id"))!
    .slice(0, 8)
    .toUpperCase();
  const purpose = `Комиссия Synyp 2027-02, код ${code}`;
  await expect(steps).toContainText("9 000,00 ₸");
  await expect(steps.getByTestId("payment-purpose")).toHaveText(purpose);
  // Teachers pay from the phone: the page must fit its width.
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 375, height: 812 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await page.setViewportSize(desktop);
  await submit("Сообщить о банковском переводе", {
    paymentDate: "2027-02-28",
    amountKzt: "9500",
  });
  await expect(bill).toContainText("ожидает подтверждения");
  await expect(bill).toContainText("закроем ведомость в ближайшее время");
  await expect(steps).toHaveCount(0);
  await expect(bill.locator("strong").first()).toHaveText("9 000,00 ₸");
  await login(page, adminEmail);
  // The administrator finds the statement by the purpose from the bank statement.
  await page.goto("/admin/finance");
  await page.getByLabel(/^Код ведомости/).fill(purpose);
  await page.getByRole("button", { name: "Найти ведомость" }).click();
  await expect(page).toHaveURL(new RegExp("teacher=" + owner.id));
  await expect(bill).toContainText("Код ведомости: " + code);
  await submit("Подтвердить поступление платформе", {
    bankReference: "SYNTHETIC-E2E-0001",
  });
  // The panel only requested the decision: nothing is credited until the trusted path
  // confirms the displayed snapshot with a TOTP code.
  await page.reload();
  await expect(page.getByTestId("transfer-pending")).toHaveCount(1);
  expect(await db.financeReceipt.count()).toBe(0);
  await confirmReceipts();
  await login(page, teacher);
  await page.goto("/teacher/finance");
  await expect(page.getByTestId("finance-credit")).toHaveText("500,00 ₸");
  await expect(bill.locator("strong").first()).toHaveText("0,00 ₸");
  const immutableId = (await bill.getAttribute("data-statement-id"))!;
  const snapshot = () =>
    db.financeStatement.findUniqueOrThrow({
      where: { id: immutableId },
      include: {
        lines: {
          orderBy: { id: "asc" },
          include: { sources: { orderBy: { eventId: "asc" } } },
        },
        allocations: { orderBy: { id: "asc" } },
      },
    });
  const before = await snapshot();
  expect(before.lines.map((l) => [l.tariff, l.amountTiyn])).toEqual([
    ["ONE_WEEK_LESSON_VALUE", 900000n],
  ]);
  const csv = await page.request.get(
    (await bill.getByRole("link", { name: /CSV/ }).getAttribute("href"))!,
  );
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toContain('"900000"');
  await startServer(false);
  await page.goto("/teacher/finance");
  await expect(page.getByTestId("finance-credit")).toHaveText("500,00 ₸");
  await expect(bill.locator("strong").first()).toHaveText("0,00 ₸");
  await submit("Записать занятие", {
    enrollmentId: "first",
    priceBasis: "ENROLLMENT_TERMS",
    localDate: "2026-01-17",
    startTime: "10:00",
    amountKzt: "3000",
    status: "PAID",
  });
  await login(page, adminEmail);
  await page.goto(adminPath);
  await submit("Подтвердить декларацию");
  await confirmDeclarations();
  await page.reload();
  await submit("Выпустить ведомость", { billingMonth: "2027-03" }, 409);
  await expect(page.locator("[data-statement-id]")).toHaveCount(1);
  expect(
    (
      await db.financeLine.findMany({
        where: { statement: { teacherId: owner.id } },
      })
    ).map((x) => x.amountTiyn),
  ).toEqual([900000n]);
  await login(page, teacher);
  await page.goto("/teacher/finance");
  const first = await db.tuitionEvent.findFirstOrThrow({
    where: {
      teacherId: owner.id,
      kind: "PAYMENT",
      lesson: { localDate: new Date("2026-01-10T00:00:00Z") },
    },
  });
  const event = page.locator('[data-event-id="' + first.id + '"]');
  await event.locator("summary").click();
  await submit(
    "Записать возврат",
    { amountKzt: "1500", reason: "REFUND_TO_PARENT" },
    200,
    event,
  );
  await login(page, adminEmail);
  await page.goto(adminPath);
  await submit("Подтвердить декларацию");
  await confirmDeclarations();
  await page.reload();
  await submit("Выпустить ведомость", { billingMonth: "2027-03" });
  await confirmIssues();
  const correction = await db.financeStatement.findFirstOrThrow({
    where: { teacherId: owner.id, billingMonth: "2027-03" },
    include: { lines: true },
  });
  expect(correction.amountTiyn).toBe(-150000n);
  expect(correction.lines[0]?.targetTiyn).toBe(750000n);
  expect(await snapshot()).toEqual(before);
});

test("FIN02 пересмотр первой недели после выпуска: MFA администратора, разница в новой ведомости", async ({
  page,
  browser,
}) => {
  // Multiple trusted confirmations must wait for distinct real TOTP steps.
  test.setTimeout(420000);
  // Continues FIN01: week 10–16 January fixed by statement 2027-02, refund in 2027-03,
  // 7 500 ₸ billed. A paid lesson on 8 January is declared afterwards.
  async function submit(
    label: string,
    scope = page.locator("main"),
    fields: Record<string, string> = {},
    expectedStatus = 200,
  ) {
    const form = scope
      .locator("form")
      .filter({ has: page.getByRole("button", { name: label, exact: true }) });
    for (const [name, value] of Object.entries(fields)) {
      const field = form.locator('[name="' + name + '"]');
      if (name === "enrollmentId") await field.selectOption({ index: 1 });
      else if (["status", "priceBasis", "reason"].includes(name))
        await field.selectOption(value);
      else await field.fill(value);
    }
    await form.getByRole("checkbox").check();
    const response = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" && r.url().endsWith("/api/finance"),
    );
    await form.getByRole("button", { name: label, exact: true }).click();
    expect((await response).status()).toBe(expectedStatus);
  }
  const owner = await db.user.findUniqueOrThrow({
    where: { email: teacher },
    select: { id: true },
  });
  const adminPath = "/admin/finance?teacher=" + owner.id;
  const issued = () =>
    db.financeStatement.findMany({
      where: { teacherId: owner.id },
      include: {
        lines: {
          orderBy: { id: "asc" },
          include: { sources: { orderBy: { eventId: "asc" } } },
        },
      },
      orderBy: { billingMonth: "asc" },
    });
  const before = await issued();
  expect(before.map((s) => [s.billingMonth, s.amountTiyn])).toEqual([
    ["2027-02", 900000n],
    ["2027-03", -150000n],
  ]);
  await login(page, teacher);
  await page.goto("/teacher/finance");
  await submit("Записать занятие", page.locator("main"), {
    enrollmentId: "first",
    priceBasis: "ENROLLMENT_TERMS",
    localDate: "2026-01-08",
    startTime: "10:00",
    amountKzt: "3000",
    status: "PAID",
  });
  await login(page, adminEmail);
  await page.goto(adminPath);
  await submit(
    "Подтвердить декларацию",
    page
      .locator("[data-event-id]")
      .filter({
        has: page.getByRole("button", {
          name: "Подтвердить декларацию",
          exact: true,
        }),
      })
      .first(),
  );
  await confirmDeclarations();
  await page.reload();
  const revision = page.locator("[data-week-revision]");
  await expect(revision).toHaveCount(1);
  await expect(revision).toContainText("10 января 2026 г. — 16 января 2026 г.");
  await expect(revision).toContainText("8 января 2026 г. — 14 января 2026 г.");
  await expect(revision.getByTestId("week-revision-difference")).toContainText(
    "Изменение стоимости недели 3 000,00 ₸",
  );
  await expect(revision.getByTestId("week-revision-next-line")).toContainText(
    "3 000,00 ₸",
  );
  await expect(revision).toContainText("уже выставлено по связи 7 500,00 ₸");
  const decisionKey = (await revision.getAttribute("data-week-revision"))!;
  const relationshipId = (
    await db.commissionLesson.findFirstOrThrow({
      where: { localDate: new Date("2026-01-08T00:00:00Z") },
    })
  ).relationshipId;
  const decision = {
    action: "week-revision",
    relationshipId,
    decisionKey,
    decision: "APPROVED",
    reason: "LATE_DECLARATION_VERIFIED",
  };
  // A new administrator session without the second factor cannot decide.
  const unverified = await browser.newContext({ baseURL: origin });
  try {
    const p = await unverified.newPage();
    await p.goto("/login");
    await p.getByLabel("Email", { exact: true }).fill(adminEmail);
    await p.getByLabel("Пароль", { exact: true }).fill(password);
    await p.getByRole("button", { name: "Войти", exact: true }).click();
    await expect(p).toHaveURL(/\/account\/mfa$/);
    await p.goto(adminPath);
    await expect(p).toHaveURL(/account\/mfa/);
    const r = await p.request.post("/api/finance", {
      headers: { Origin: origin },
      data: { ...decision, requestId: crypto.randomUUID() },
    });
    expect(r.status()).toBe(403);
  } finally {
    await unverified.close();
  }
  // The teacher cannot decide on his own commission and does not see the case.
  await login(page, teacher);
  expect(
    (
      await page.request.post("/api/finance", {
        headers: { Origin: origin },
        data: { ...decision, requestId: crypto.randomUUID() },
      })
    ).status(),
  ).toBe(403);
  await page.goto("/teacher/finance");
  await expect(page.locator("[data-week-revision]")).toHaveCount(0);
  expect(await db.commissionWeekRevision.count()).toBe(0);
  await login(page, adminEmail);
  await page.goto(adminPath);
  await submit(
    "Одобрить пересмотр недели",
    page.locator("[data-week-revision]"),
  );
  // The panel only requested the decision: no revision exists until the trusted path
  // confirms the displayed snapshot with a TOTP code.
  await page.reload();
  await expect(page.getByTestId("week-revision-pending")).toHaveCount(1);
  expect(await db.commissionWeekRevision.count()).toBe(0);
  await confirmRevisions();
  await page.reload();
  await expect(page.locator("[data-week-revision]")).toHaveCount(0);
  await expect(
    page.locator('[data-week-revision-decision="APPROVED"]'),
  ).toContainText("10 января 2026 г. → 8 января 2026 г.");
  await expect(page.locator("main")).toContainText(
    "Начало недели: 8 января 2026 г. (после пересмотра; первоначально 10 января 2026 г.)",
  );
  await submit("Выпустить ведомость", page.locator("main"), {
    billingMonth: "2027-04",
  });
  await confirmIssues();
  await page.reload();
  await submit(
    "Выпустить ведомость",
    page.locator("main"),
    { billingMonth: "2027-05" },
    409,
  );
  const after = await issued();
  expect(after.slice(0, 2)).toEqual(before);
  expect(
    after[2]!.lines.map((l) => [l.previousTiyn, l.amountTiyn, l.targetTiyn]),
  ).toEqual([[750000n, 300000n, 1050000n]]);
  const saved = await db.commissionWeekRevision.findFirstOrThrow({
    include: { sources: true },
  });
  expect(saved).toMatchObject({
    sequence: 1,
    decision: "APPROVED",
    differenceTiyn: 300000n,
    billedBeforeTiyn: 750000n,
  });
  expect(
    await db.auditEvent.count({
      where: {
        action: "finance.week.revision-approved.2026-01-10.2026-01-08",
      },
    }),
  ).toBe(1);
  await login(page, teacher);
  await page.goto("/teacher/finance");
  // FIN01 left 2 000 ₸ of credit (500 ₸ overpayment + 1 500 ₸ correction).
  await expect(page.locator("[data-statement-id]").first()).toContainText(
    "Выставлено: 3 000,00 ₸ · зачтено: 2 000,00 ₸",
  );
  // A second distinct earlier lesson changes the effective window again.
  await submit("Записать занятие", page.locator("main"), {
    enrollmentId: "first",
    priceBasis: "ENROLLMENT_TERMS",
    localDate: "2026-01-05",
    startTime: "10:00",
    amountKzt: "3000",
    status: "PAID",
  });
  await login(page, adminEmail);
  await page.goto(adminPath);
  await submit("Подтвердить декларацию");
  await confirmDeclarations();
  await page.reload();
  await expect(revision).toContainText("5 января 2026 г. — 11 января 2026 г.");
  const secondKey = await revision.getAttribute("data-week-revision");
  const accepted = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/finance") &&
      response.request().method() === "POST",
  );
  await submit("Одобрить пересмотр недели", revision);
  const request = (await accepted).request().postDataJSON();
  expect(request.decisionKey).toBe(secondKey);
  const replay = await page.request.post("/api/finance", {
    headers: { Origin: origin },
    data: request,
  });
  expect(replay.status()).toBe(200);
  await confirmRevisions();
  await page.reload();
  await submit("Выпустить ведомость", page.locator("main"), {
    billingMonth: "2027-05",
  });
  await confirmIssues();
  const final = await issued();
  expect(final.slice(0, 3)).toEqual(after);
  expect(
    final[3]!.lines.map((l) => [l.previousTiyn, l.targetTiyn, l.amountTiyn]),
  ).toEqual([[1050000n, 750000n, -300000n]]);
  expect(
    await db.commissionWeekRevision.count({ where: { relationshipId } }),
  ).toBe(2);
});

async function submitContribution(page: Page, label: string) {
  if (["Отправить отзыв", "Отправить ответ"].includes(label))
    await page
      .getByRole("button", { name: "Предварительный просмотр", exact: true })
      .click();
  const response = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" && r.url().endsWith("/api/contributions"),
  );
  await page.getByRole("button", { name: label, exact: true }).click();
  expect((await response).status()).toBe(200);
  await page.reload();
}
test("REV01 зачисление, отзыв после 14 дней, модерация и публичный ответ", async ({
  page,
}, info) => {
  const email = "review-parent@example.test";
  await register(page, email, "PARENT");
  await verifyEmail(page, email);
  await login(page, email);
  await page.getByLabel("Контактный телефон / WhatsApp").fill("+77000000006");
  await page.getByRole("button", { name: "Сохранить профиль" }).click();
  await expect(page.getByRole("status")).toContainText("Профиль сохранён");
  const id = await apply(page);
  await login(page, teacher);
  await page.goto("/teacher/applications/" + id);
  expect(
    (await applicationAction(page, "Одобрить и выделить место")).status(),
  ).toBe(200);
  await login(page, email);
  await page.goto("/parent/reviews");
  await expect(page.getByText(/Отзыв доступен с/)).toBeVisible();
  await db.enrollment.update({
    where: { applicationId: id },
    data: { startedAt: new Date(Date.now() - 15 * 86400000) },
  });
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });
  const review =
    "Объяснения понятны, на занятии удалось разобрать сложные задачи.";
  await page.getByLabel("Текст отзыва").fill(review);
  await page.getByRole("checkbox").check();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("review-form-mobile.png"),
    fullPage: true,
  });
  await submitContribution(page, "Отправить отзыв");
  const profile = await db.teacherProfile.findFirstOrThrow({
    where: { user: { email: teacher } },
  });
  const url = "/teachers/" + profile.slug;
  await page.goto(url);
  await expect(page.locator("main")).not.toContainText(review);
  for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
    const response = await page.request.get(url, { headers });
    const body = await response.text();
    expect(body).not.toContain(review);
    expect(body).not.toContain(email);
  }
  await login(page, adminEmail);
  await page.goto("/admin/reviews");
  await submitContribution(page, "Одобрить");
  await page.goto(url);
  await expect(page.locator("main")).toContainText(review);
  await login(page, teacher);
  await page.goto("/teacher/reviews");
  const reply = "Спасибо за отзыв о занятии!";
  await page.getByLabel("Ответ преподавателя").fill(reply);
  await submitContribution(page, "Отправить ответ");
  await login(page, adminEmail);
  await page.goto("/admin/reviews");
  await submitContribution(page, "Одобрить");
  await page.context().clearCookies();
  await page.goto(url);
  await expect(page.getByText(reply, { exact: true })).toBeVisible();
  await expect(page.locator("main")).toContainText("Оценок: 1");
});
test("AVA01 приватное превью, публикация в каталоге и замена", async ({
  page,
  browser,
}, info) => {
  if (process.env.E2E_USE_RUNTIME_IMAGE === "1") test.setTimeout(120000);
  const sharp = (await import("sharp")).default;
  const anonymous = await browser.newContext({ baseURL: origin });
  try {
    await login(page, teacher);
    await page.setViewportSize({ width: 390, height: 844 });
    const upload = async (color: string) => {
      await page.goto("/teacher/reviews");
      const buffer = await sharp({
        create: { width: 40, height: 40, channels: 3, background: color },
      })
        .png()
        .toBuffer();
      await page.locator('input[type="file"]').setInputFiles({
        name: "synthetic.png",
        mimeType: "image/png",
        buffer,
      });
      await expect(page.getByAltText("Предварительный просмотр")).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await submitContribution(page, "Отправить фото на проверку");
      const image = page
        .locator("article")
        .filter({ hasText: "Фотография · На проверке" })
        .locator("img");
      const src = await image.getAttribute("src");
      expect(src).toBeTruthy();
      expect((await anonymous.request.get(src!)).status()).toBe(404);
      return src!;
    };
    // Негодный файл: причина видна сразу, запрос не уходит, превью нет.
    await page.goto("/teacher/reviews");
    let sent = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/contributions"))
        sent++;
    });
    for (const [file, reason] of [
      [
        {
          name: "a.pdf",
          mimeType: "application/pdf",
          buffer: Buffer.from("%"),
        },
        "Подойдёт только фотография JPG, PNG или WebP.",
      ],
      [
        {
          name: "a.jpg",
          mimeType: "image/jpeg",
          buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
        },
        "Размер фотографии должен быть до 5 МБ.",
      ],
    ] as const) {
      await page.locator('input[type="file"]').setInputFiles(file);
      await expect(page.getByText(reason, { exact: true })).toBeVisible();
      await expect(page.getByAltText("Предварительный просмотр")).toHaveCount(
        0,
      );
      await page
        .getByRole("button", { name: "Отправить фото на проверку" })
        .click();
    }
    expect(sent).toBe(0);
    const first = await upload("blue");
    await login(page, adminEmail);
    await page.goto("/admin/reviews");
    await submitContribution(page, "Одобрить");
    expect((await anonymous.request.get(first)).headers()["content-type"]).toBe(
      "image/webp",
    );
    const pub = await anonymous.newPage();
    await pub.setViewportSize({ width: 390, height: 844 });
    await pub.goto("/groups");
    const publicAvatar = pub
      .getByRole("img", { name: "Фото: Проверенный QA преподаватель" })
      .first();
    await expect(publicAvatar).toBeVisible();
    await expect(publicAvatar).toHaveJSProperty(
      "src",
      new URL(first + "?size=128", origin).href,
    );
    await publicAvatar.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        publicAvatar.evaluate(
          (image) => (image as HTMLImageElement).naturalWidth,
        ),
      )
      .toBeGreaterThan(0);
    expect(
      await pub.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await pub.screenshot({
      path: info.outputPath("avatar-catalog-mobile.png"),
      fullPage: true,
    });
    await login(page, teacher);
    const pending = await upload("red");
    expect((await anonymous.request.get(first)).status()).toBe(200);
    if (process.env.E2E_USE_RUNTIME_IMAGE === "1") {
      await startServer(false);
      expect((await anonymous.request.get(first)).status()).toBe(200);
      expect((await anonymous.request.get(pending)).status()).toBe(404);
      expect((await page.request.get(pending)).status()).toBe(200);
      await restoreAvatarRuntime();
      expect((await anonymous.request.get("/api/health")).status()).toBe(200);
      expect((await anonymous.request.get(first)).status()).toBe(200);
      expect((await anonymous.request.get(pending)).status()).toBe(404);
      expect((await page.request.get(pending)).status()).toBe(200);
      await pub.goto("/groups");
      await expect(
        pub
          .getByRole("img", { name: "Фото: Проверенный QA преподаватель" })
          .first(),
      ).toHaveJSProperty("src", new URL(first + "?size=128", origin).href);
    }
  } finally {
    await anonymous.close();
  }
});

test("UX01 role-aware SSR header, keyboard menus, mobile navigation and logout", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  for (const [email, role, cabinet] of [
    [teacher, "Преподаватель", "Кабинет преподавателя"],
    [parent, "Родитель", "Кабинет родителя"],
    [adminEmail, "Администратор", "Кабинет администратора"],
  ]) {
    await login(page, email!);
    await page.goto("/groups");
    const header = page.locator("header");
    await expect(
      header.getByRole("link", { name: "Войти", exact: true }),
    ).toHaveCount(0);
    const html = await (await page.request.get("/groups")).text();
    expect(html.match(/<header[\s\S]*?<\/header>/)?.[0]).not.toContain(
      'href="/login"',
    );
    if (role === "Преподаватель") {
      await expect(header.locator("img")).toBeVisible();
      await expect
        .poll(() =>
          header
            .locator("img")
            .evaluate((el) => (el as HTMLImageElement).naturalWidth),
        )
        .toBeGreaterThan(0);
      await page.route("**/api/avatars/**", (route) => route.abort());
      await page.reload();
      await expect(header.locator('[aria-label^="Аватар:"]')).toBeVisible();
      await page.unroute("**/api/avatars/**");
      await page.reload();
    }
    for (const width of [360, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      if (width < 768) await header.getByLabel("Открыть главное меню").click();
      await expect(
        header.getByRole("link", { name: cabinet!, exact: true }),
      ).toBeVisible();
      if (role !== "Администратор")
        await expect(
          header.getByRole("link", { name: "Кабинет администратора" }),
        ).toHaveCount(0);
      if (width < 768) await page.keyboard.press("Escape");
      const trigger = header.getByRole("button", { name: "Меню аккаунта" });
      await trigger.focus();
      await page.keyboard.press("ArrowDown");
      await expect(
        header.getByRole("menuitem", { name: "Мой кабинет", exact: true }),
      ).toBeFocused();
      await expect(header.getByRole("menu")).toContainText(role!);
      await page.keyboard.press("End");
      await expect(
        header.getByRole("menuitem", { name: "Выйти", exact: true }),
      ).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(header.getByRole("menu")).toHaveCount(0);
      await expect(trigger).toBeFocused();
      await trigger.click();
      await page
        .locator("main h1")
        .first()
        .click({ position: { x: 1, y: 1 } });
      await expect(header.getByRole("menu")).toHaveCount(0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath(`header-${role}-${width}.png`),
        fullPage: false,
      });
    }
  }
  await login(page, parent);
  await page
    .locator("header")
    .getByRole("button", { name: "Меню аккаунта" })
    .click();
  await page.getByRole("menuitem", { name: "Выйти", exact: true }).click();
  await expect(page).toHaveURL(origin + "/");
  await expect(
    page.locator("header").getByRole("link", { name: "Войти", exact: true }),
  ).toBeVisible();
  await expect(
    page.locator("header").getByRole("button", { name: "Меню аккаунта" }),
  ).toHaveCount(0);
});

test("UX02 Cyrillic and Kazakh names and Unicode passwords through browser and Mailpit", async ({
  page,
}) => {
  test.setTimeout(120000);
  const unicodePassword = "ҚазақшаПароль-2026-安全";
  for (const [index, name] of [
    "Александр",
    "Айгерім",
    "Әлихан",
    "Нұрсұлтан",
  ].entries()) {
    const email = `unicode-browser-${index}@example.test`;
    await page.context().clearCookies();
    await page.goto("/register");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel(/^Пароль/).fill(unicodePassword);
    await page
      .getByLabel("Тип аккаунта")
      .selectOption(index % 2 ? "TEACHER" : "PARENT");
    await page.locator('[name="displayName"]').fill(name);
    await page.locator('[name="consent"]').check();
    const registered = page.waitForResponse((r) =>
      r.url().endsWith("/api/auth/register"),
    );
    await page.getByRole("button", { name: "Создать аккаунт" }).click();
    expect((await registered).status()).toBe(200);
    await verifyEmail(page, email);
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel(/^Пароль/).fill(unicodePassword);
    await page.getByRole("button", { name: "Войти", exact: true }).click();
    await expect(page).toHaveURL(/\/(parent|teacher)$/);
    await page
      .locator("header")
      .getByRole("button", { name: "Меню аккаунта" })
      .click();
    await expect(page.getByRole("menu")).toContainText(name);
    expect((await db.user.findUniqueOrThrow({ where: { email } })).name).toBe(
      name,
    );
  }
});

test("UX03 searchable subjects, levels, explicit exam pairs, publication notices and moderated suggestion", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  await login(page, teacher);
  await page.setViewportSize({ width: 360, height: 900 });
  await page.goto("/teacher/groups/new");
  const select = async (label: string, search: string, name: string) => {
    await page.getByRole("combobox", { name: label, exact: true }).click();
    await page.getByLabel(`Поиск: ${label}`, { exact: true }).fill(search);
    await page
      .getByRole("listbox")
      .getByRole("option", { name, exact: true })
      .click();
  };
  await page
    .getByRole("button", { name: "Сохранить черновик", exact: true })
    .click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Проверьте поля:" }),
  ).toContainText("название");
  await expect(
    page.getByRole("alert").filter({ hasText: "Проверьте поля:" }),
  ).toContainText("предмет");
  await page.getByRole("combobox", { name: "Предмет", exact: true }).click();
  await expect(
    page.getByRole("listbox").getByRole("option").first(),
  ).toBeVisible();
  await page
    .getByLabel("Поиск: Предмет", { exact: true })
    .fill("несуществующийпредмет");
  await expect(
    page.getByText("Ничего не найдено", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Поиск: Предмет", { exact: true }).fill("мАт");
  await expect(
    page
      .getByRole("listbox")
      .getByRole("option", { name: "Математика", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("listbox")
      .getByRole("option", { name: "Высшая математика", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Поиск: Предмет", { exact: true }).press("Escape");
  await select("Класс или уровень", "7 класс", "7 класс");
  await select("Экзамен", "SAT", "SAT");
  await select("Раздел экзамена", "Math", "Math / Математика");
  await expect(
    page.getByRole("combobox", { name: "Предмет", exact: true }),
  ).toContainText("Математика");
  await select("Экзамен", "IELTS", "IELTS");
  await expect(page.locator('[name="examComponentId"]')).toHaveValue("");
  await page
    .getByRole("combobox", { name: "Раздел экзамена", exact: true })
    .click();
  await expect(
    page
      .getByRole("listbox")
      .getByRole("option", { name: "Math / Математика", exact: true }),
  ).toHaveCount(0);
  await page
    .getByLabel("Поиск: Раздел экзамена", { exact: true })
    .fill("sPeAk");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("combobox", { name: "Раздел экзамена", exact: true }),
  ).toContainText("Speaking");
  await expect(page.getByText("IELTS Academic", { exact: true })).toBeVisible();
  await page
    .getByText("Предложить отсутствующий уровень", { exact: true })
    .click();
  await page
    .getByLabel("Название нового уровня")
    .fill("Синтетический разговорный уровень UX");
  const suggested = page.waitForResponse((r) =>
    r.url().endsWith("/api/teaching"),
  );
  await page
    .getByRole("button", { name: "Предложить уровень", exact: true })
    .click();
  expect((await suggested).status()).toBe(200);
  await expect(
    page.getByText(/Предложение передано администратору/),
  ).toBeVisible();
  await page.locator('[name="title"]').fill("Синтетический IELTS Speaking UX");
  await page
    .locator('textarea[name="description"]')
    .fill(
      "Синтетическое описание программы разговорных занятий для взрослых, без контактов и персональных данных.",
    );
  await page.locator('[name="startDate"]').fill("2027-05-01");
  await page.locator('[name="lessonPrice"]').fill("3000");
  await page.locator('[name="monthlyPrice"]').fill("24000");
  const submitted = await teachingAction(page, "Отправить на проверку");
  expect(submitted.status()).toBe(200);
  await expect(page).toHaveURL(/\/teacher\/groups\/[a-f0-9-]+$/);
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Группа отправлена на проверку" })
      .first(),
  ).toBeVisible();
  const editUrl = page.url();
  await page.reload();
  await expect(
    page.getByRole("status").filter({ hasText: "На проверке" }),
  ).toBeVisible();
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath(`group-form-${width}.png`),
      fullPage: true,
    });
  }
  await login(page, adminEmail);
  await page.goto("/admin?section=taxonomy");
  const article = page
    .locator("article")
    .filter({ hasText: "Синтетический разговорный уровень UX" });
  const form = article.locator("form").filter({
    has: page.getByRole("button", { name: "Одобрить уровень", exact: true }),
  });
  await form.getByRole("checkbox").check();
  const approved = page.waitForResponse((r) => r.url().endsWith("/api/admin"));
  await form
    .getByRole("button", { name: "Одобрить уровень", exact: true })
    .click();
  expect((await approved).status()).toBe(200);
  expect(
    await db.educationLevel.count({
      where: { name: "Синтетический разговорный уровень UX" },
    }),
  ).toBe(1);
  await page.goto("/admin?section=groups");
  const groupArticle = page
    .locator("article")
    .filter({ hasText: "Синтетический IELTS Speaking UX" });
  await expect(groupArticle).toContainText("IELTS Academic");
  const groupForm = groupArticle.locator("form").filter({
    has: page.getByRole("button", { name: "Одобрить группу", exact: true }),
  });
  await groupForm.locator('[name="reason"]').selectOption("APPROVED_CONTENT");
  await groupForm.getByRole("checkbox").check();
  const published = page.waitForResponse((r) => r.url().endsWith("/api/admin"));
  await groupForm
    .getByRole("button", { name: "Одобрить группу", exact: true })
    .click();
  expect((await published).status()).toBe(200);
  const publicGroup = await db.group.findUniqueOrThrow({
    where: { id: editUrl.split("/").at(-1)! },
  });
  await page.goto(`/groups/${publicGroup.slug}`);
  await expect(page.locator("main")).toContainText("Speaking / Говорение");
  await expect(page.locator("main")).toContainText("IELTS Academic");
  await login(page, teacher);
  await page.goto(editUrl);
  await select(
    "Класс или уровень",
    "Синтетический разговорный",
    "Синтетический разговорный уровень UX",
  );
});

test("UX04 shared phone normalization in browser and server", async ({
  page,
}) => {
  test.setTimeout(120000);
  await login(page, other);
  // Имя преподавателя в профиле аккаунта не редактируется: только публичный профиль.
  await page.goto("/account");
  await expect(page.locator('[name="displayName"]')).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "публичном профиле" }),
  ).toHaveAttribute("href", "/teacher#public-profile");
  for (const input of ["77000000095", "87000000095", "+7 (700) 000-00-95"]) {
    await page.goto("/account");
    const field = page.getByLabel("Контактный телефон / WhatsApp");
    await field.fill(input);
    await field.blur();
    await expect(field).toHaveValue("+7 7000000095");
    const saved = page.waitForResponse((r) =>
      r.url().endsWith("/api/auth/profile"),
    );
    await page
      .getByRole("button", { name: "Сохранить профиль", exact: true })
      .click();
    expect((await saved).status()).toBe(200);
    expect(
      (await db.user.findUniqueOrThrow({ where: { email: other } })).phone,
    ).toBe("+77000000095");
  }
  const invalid = await page.request.post("/api/auth/profile", {
    headers: { Origin: origin },
    data: { phone: "89161234567", city: "" },
  });
  expect(invalid.status()).toBe(400);
  const field = page.getByLabel("Контактный телефон / WhatsApp");
  await field.fill("123");
  await field.blur();
  expect(
    await field.evaluate((el) => (el as HTMLInputElement).checkValidity()),
  ).toBe(false);
});

test("SEC01 Content Security Policy: a fresh nonce on every page, scripts carry it, no violations", async ({
  page,
  browserName,
}) => {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (
      /Content Security Policy|Refused to (execute|load|apply)/i.test(
        message.text(),
      )
    )
      violations.push(message.text());
  });
  page.on("pageerror", (error) => {
    // WebKit сообщает как об ошибке о предзагрузке ссылки, отменённой уходом со
    // страницы. Это не нарушение политики; всё остальное считается.
    if (
      browserName === "webkit" &&
      /[?&]_rsc=\S+ due to access control checks\.$/.test(error.message)
    )
      return;
    violations.push(error.message);
  });
  const nonces = new Set<string>();
  const visit = async (path: string) => {
    const response = await page.goto(path);
    const policy = response!.headers()["content-security-policy"] ?? "";
    expect(policy).toContain("'strict-dynamic'");
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).not.toContain("unsafe-eval");
    const nonce = /'nonce-([^']+)'/.exec(policy)?.[1];
    expect(nonce).toBeTruthy();
    nonces.add(nonce!);
    // Every script of the page carries the nonce of this very response.
    const scripts = await page
      .locator("script")
      .evaluateAll((elements) =>
        elements.map((s) => (s as HTMLScriptElement).nonce),
      );
    expect(scripts.length).toBeGreaterThan(0);
    expect(scripts.every((n) => n === nonce)).toBe(true);
  };
  for (const path of ["/", "/groups", "/login", "/register"]) await visit(path);
  // Signed-in pages work under the same policy, including client-side code: the phone
  // field is normalised in the browser (as in UX04), without saving anything.
  await login(page, other);
  await visit("/account");
  await visit("/teacher");
  await page.goto("/account");
  const phone = page.getByLabel("Контактный телефон / WhatsApp");
  await phone.fill("87000000095");
  await phone.blur();
  await expect(phone).toHaveValue("+7 7000000095");
  expect(nonces.size).toBe(6);
  expect(violations).toEqual([]);
});

test("GUEST01 заявка без регистрации: две кнопки, подсказка о статусе, форма с телефона", async ({
  page,
}) => {
  // Демо-группы закрыты для заявок: на время теста группа и профиль становятся обычными.
  const g = await db.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-3" },
  });
  await db.group.update({ where: { id: g.id }, data: { isDemo: false } });
  await db.teacherProfile.update({
    where: { userId: g.teacherId },
    data: { isDemo: false },
  });
  try {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/groups/demo-lesson-3");
    // На телефоне цена и «Записаться» видны сразу; время — по городу; данные для поиска.
    await expect(page.getByRole("link", { name: "Записаться" })).toBeVisible();
    await expect(page.getByText("по времени Алматы")).toBeVisible();
    const course = JSON.parse(
      (await page
        .locator('script[type="application/ld+json"]')
        .textContent()) ?? "{}",
    );
    expect(course["@graph"][0]).toMatchObject({
      "@type": "Course",
      offers: { priceCurrency: "KZT" },
    });
    const guest = page.getByRole("link", {
      name: "Оставить заявку без регистрации",
    });
    await expect(guest).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Войти и подать заявку" }),
    ).toBeVisible();
    // Длинные подписи кнопок переносятся: страница не шире экрана телефона.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await expect(
      page.getByText("Хотите следить за статусом заявки — зарегистрируйтесь."),
    ).toBeVisible();
    await guest.click();
    await expect(page).toHaveURL(/\/groups\/demo-lesson-3\/apply$/);
    await expect(
      page.getByText("Хотите следить за статусом заявки?"),
    ).toBeVisible();
    await page.getByLabel("Ваше имя").fill("Айгерим 1");
    await page.getByLabel("Телефон с WhatsApp").fill("8 701 000 00 97");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Отправить заявку" }).click();
    await expect(page.getByText(/только буквы/)).toBeVisible();
    await page.getByLabel("Ваше имя").fill("Айгерим");
    await page.getByRole("button", { name: "Отправить заявку" }).click();
    await expect(page.getByText(/^Заявка отправлена/)).toBeVisible();
    await expect(
      page.getByText(/Статус этой заявки на сайте не виден/),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    const parent = await db.user.findFirstOrThrow({
      where: { guest: true, phone: "+77010000097" },
    });
    expect(
      await db.application.count({
        where: {
          status: "PENDING",
          guestName: "Айгерим",
          relationship: { parentId: parent.id, groupId: g.id },
        },
      }),
    ).toBe(1);
  } finally {
    await db.group.update({ where: { id: g.id }, data: { isDemo: true } });
    await db.teacherProfile.update({
      where: { userId: g.teacherId },
      data: { isDemo: true },
    });
  }
});

test("GROW01 быстрые фильтры, превью ссылки, «предмет в городе» и «Поделиться»", async ({
  page,
  request,
}) => {
  // С середины набора сервер работает без демо-режима: на время теста группы 2 и 3
  // и их преподаватель становятся обычными (как в GUEST01), потом всё возвращается.
  const slugs = ["demo-lesson-2", "demo-lesson-3"];
  const fixture = await db.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-2" },
    include: { publishedRevision: { include: { subject: true, city: true } } },
  });
  await db.group.updateMany({
    where: { slug: { in: slugs } },
    data: { isDemo: false },
  });
  await db.teacherProfile.update({
    where: { userId: fixture.teacherId },
    data: { isDemo: false },
  });
  try {
    // Быстрые фильтры видны без раскрытия формы и включаются одним нажатием.
    await page.goto("/groups");
    await page.getByRole("link", { name: "Онлайн", exact: true }).click();
    await expect(page).toHaveURL(/format=ONLINE/);
    await expect(
      page
        .getByRole("navigation", { name: "Быстрые фильтры" })
        .getByRole("link", { name: /Онлайн — выбрано/ }),
    ).toHaveAttribute("aria-current", "true");

    // Превью ссылки на группу: картинка PNG для WhatsApp, адрес настоящего сайта.
    expect((await page.goto("/groups/demo-lesson-2"))?.status()).toBe(200);
    const image = await page
      .locator('meta[property="og:image"]')
      .first()
      .getAttribute("content");
    expect(image).toBe(
      "http://127.0.0.1:3003/groups/demo-lesson-2/opengraph-image",
    );
    const png = await request.get("/groups/demo-lesson-2/opengraph-image");
    expect(png.status()).toBe(200);
    expect(png.headers()["content-type"]).toContain("image/png");
    expect((await png.body()).length).toBeGreaterThan(5000);
    expect(
      (await request.get("/groups/no-such-group/opengraph-image")).status(),
    ).toBe(404);
    const home = await request.get("/");
    expect(await home.text()).toContain(
      'property="og:image" content="http://127.0.0.1:3003/opengraph-image"',
    );

    // «Предмет в городе»: заголовок, факты, вопросы-ответы и их разметка.
    const r = fixture.publishedRevision!;
    await page.goto(`/subjects/${r.subject.slug}/${r.city!.slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      `${r.subject.name} в городе ${r.city!.name}`,
    );
    await expect(
      page.getByRole("heading", { name: "Вопросы и ответы" }),
    ).toBeVisible();
    const faq = await page
      .locator('script[type="application/ld+json"]')
      .allTextContents();
    expect(faq.some((t) => JSON.parse(t)["@type"] === "FAQPage")).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);

    // «Поделиться»: ссылка в WhatsApp с текстом и адресом группы.
    await page.goto("/groups/demo-lesson-3");
    const share = page.getByRole("link", { name: "Поделиться в WhatsApp" });
    await expect(share).toBeVisible();
    const href = decodeURIComponent((await share.getAttribute("href"))!);
    expect(href.startsWith("https://wa.me/?text=")).toBe(true);
    expect(href).toContain("/groups/demo-lesson-3");
    expect(href).toContain("в месяц");
  } finally {
    await db.group.updateMany({
      where: { slug: { in: slugs } },
      data: { isDemo: true },
    });
    await db.teacherProfile.update({
      where: { userId: fixture.teacherId },
      data: { isDemo: true },
    });
  }
});

test("KK01 казахская версия: язык, адреса, hreflang, переключатель, заявка и вход", async ({
  page,
  request,
}) => {
  // Казахский текст по русскому ключу; без перевода тест падает (строки без кириллицы
  // не переводятся).
  const T = (ru: string) => {
    if (!/[А-Яа-яЁё]/.test(ru)) return ru;
    const text = kk[ru] ?? kkClient[ru];
    if (!text) throw new Error(`Нет казахского перевода: ${ru}`);
    return text;
  };
  // Как в GUEST01: группа 3 и её преподаватель на время теста — обычные.
  const g = await db.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-3" },
    include: { publishedRevision: { include: { subject: true } } },
  });
  await db.group.update({ where: { id: g.id }, data: { isDemo: false } });
  await db.teacherProfile.update({
    where: { userId: g.teacherId },
    data: { isDemo: false },
  });
  try {
    // Главная: язык документа, канонический адрес и hreflang обеих версий.
    await page.goto("/kk");
    await expect(page.locator("html")).toHaveAttribute("lang", "kk");
    const head = await page.evaluate(() => ({
      canonical: document
        .querySelector('link[rel="canonical"]')
        ?.getAttribute("href"),
      alternates: Object.fromEntries(
        [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map(
          (l) => [l.getAttribute("hreflang"), l.getAttribute("href")],
        ),
      ),
    }));
    expect(head.canonical).toBe(`${origin}/kk`);
    expect(head.alternates).toEqual({
      ru: expect.stringMatching(/^http:\/\/127\.0\.0\.1:3003\/?$/),
      kk: `${origin}/kk`,
      "x-default": expect.stringMatching(/^http:\/\/127\.0\.0\.1:3003\/?$/),
    });
    // Внутренние ссылки шапки остаются в казахской версии (кроме переключателя).
    const links = await page
      .locator("header a[href^='/']:not([hreflang])")
      .evaluateAll((all) => all.map((a) => a.getAttribute("href")!));
    expect(links.length).toBeGreaterThan(0);
    expect(links.filter((h) => h !== "/kk" && !h.startsWith("/kk/"))).toEqual(
      [],
    );
    // Переключатель: та же страница на другом языке, в том числе после перехода
    // внутри приложения (шапка при нём не перерисовывается), с полной загрузкой:
    // меняются и шапка, и язык документа.
    await page.locator("header a[href='/kk/groups']").first().click();
    await expect(page).toHaveURL(`${origin}/kk/groups`);
    await page
      .getByRole("link", { name: "Переключить на русский язык" })
      .click();
    await expect(page).toHaveURL(`${origin}/groups`);
    await expect(page.locator("html")).toHaveAttribute("lang", "ru");
    await expect(
      page.locator("header a[href='/groups']").first(),
    ).toBeVisible();
    await page.goto("/groups/demo-lesson-3");
    await page.getByRole("link", { name: "Қазақ тіліне ауысу" }).click();
    await expect(page).toHaveURL(`${origin}/kk/groups/demo-lesson-3`);
    await expect(page.locator("html")).toHaveAttribute("lang", "kk");

    // Страница группы: время и предмет по-казахски, превью и «Поделиться» — /kk.
    await expect(page.getByText("Алматы уақытымен").first()).toBeVisible();
    await expect(
      page.getByText(T(g.publishedRevision!.subject.name)).first(),
    ).toBeVisible();
    expect(
      await page
        .locator('meta[property="og:image"]')
        .first()
        .getAttribute("content"),
    ).toBe(`${origin}/kk/groups/demo-lesson-3/opengraph-image`);
    const png = await request.get("/kk/groups/demo-lesson-3/opengraph-image");
    expect(png.status()).toBe(200);
    expect(png.headers()["content-type"]).toContain("image/png");
    const share = decodeURIComponent(
      (await page
        .getByRole("link", { name: T("Поделиться в WhatsApp") })
        .getAttribute("href"))!,
    );
    expect(share).toContain("/kk/groups/demo-lesson-3");
    expect(share).toContain("айына");

    // Заявка без регистрации: форма и ответы сервера по-казахски.
    await page
      .getByRole("link", { name: T("Оставить заявку без регистрации") })
      .click();
    await expect(page).toHaveURL(/\/kk\/groups\/demo-lesson-3\/apply$/);
    await page.getByLabel(T("Ваше имя")).fill("Айгерим 1");
    await page.getByLabel(T("Телефон с WhatsApp")).fill("8 701 000 00 96");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: T("Отправить заявку") }).click();
    await expect(
      page.getByText(
        T(
          "Имя: только буквы кириллицы или латиницы, пробел, дефис и апостроф — от 2 до 60 символов.",
        ),
      ),
    ).toBeVisible();
    await page.getByLabel(T("Ваше имя")).fill("Айгерим");
    await page.getByRole("button", { name: T("Отправить заявку") }).click();
    await expect(
      page.getByText(
        T(
          "Заявка отправлена. Если преподаватель её одобрит, он напишет вам в WhatsApp.",
        ),
      ),
    ).toBeVisible();

    // Вход из казахской версии возвращает в казахский кабинет.
    await page.context().clearCookies();
    await page.goto("/kk/parent");
    await expect(page).toHaveURL(/\/kk\/login\?next=%2Fkk%2Fparent$/);
    await page.getByLabel(T("Email"), { exact: true }).fill(parent);
    await page.getByLabel(T("Пароль"), { exact: true }).fill(password);
    await page.getByRole("button", { name: T("Войти"), exact: true }).click();
    await expect(page).toHaveURL(`${origin}/kk/parent`);
    await expect(page.locator("html")).toHaveAttribute("lang", "kk");

    // Несуществующая страница — 404 по-казахски. API и файлы Next под /kk не
    // открываются: закрытие /api/internal в ops/Caddyfile не обходится через /kk.
    for (const path of [
      "/kk/api/health",
      "/kk/api/internal/mail",
      "/kk/_next/x",
    ])
      expect((await request.get(path)).status(), path).toBe(404);
    expect((await page.goto("/kk/no-such-page"))?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: T("Страница не найдена") }),
    ).toBeVisible();

    // Карта сайта — обе версии с hreflang; robots закрывает и казахские кабинеты.
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).toContain(`<loc>${origin}/kk/groups/demo-lesson-3</loc>`);
    expect(sitemap).toContain(
      `hreflang="kk" href="${origin}/kk/groups/demo-lesson-3"`,
    );
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toContain("Disallow: /kk/parent");
  } finally {
    await db.group.update({ where: { id: g.id }, data: { isDemo: true } });
    await db.teacherProfile.update({
      where: { userId: g.teacherId },
      data: { isDemo: true },
    });
  }
});

test("KK02 казахский кабинет преподавателя: письмо, первые шаги, форма группы и платежи", async ({
  page,
}) => {
  const T = (ru: string) => {
    if (!/[А-Яа-яЁё]/.test(ru)) return ru;
    const text = kk[ru] ?? kkClient[ru];
    if (!text) throw new Error(`Нет казахского перевода: ${ru}`);
    return text;
  };
  const email = "qa-kk-teacher@example.test";
  await page.context().clearCookies();
  // Регистрация из казахской версии: письмо приходит по-казахски, ссылка — на /kk.
  await page.goto("/kk/register");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel(T("Пароль")).fill(password);
  await page.getByLabel(T("Тип аккаунта")).selectOption("TEACHER");
  await page.getByLabel(T("Публичное имя")).fill("Синтетический QA мұғалім");
  await page.locator('[name="consent"]').check();
  const registered = page.waitForResponse((r) =>
    r.url().endsWith("/api/auth/register"),
  );
  await page.getByRole("button", { name: T("Создать аккаунт") }).click();
  expect((await registered).status()).toBe(200);
  await sendPendingMail();
  const list = (await (
    await fetch(
      `http://127.0.0.1:8025/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
    )
  ).json()) as { messages: { ID: string }[] };
  expect(list.messages.length).toBeGreaterThan(0);
  const mail = (await (
    await fetch(`http://127.0.0.1:8025/api/v1/message/${list.messages[0]!.ID}`)
  ).json()) as { Subject: string; Text: string };
  expect(mail.Subject).toContain(T("Подтвердите email"));
  expect(mail.Text).not.toContain("Если вы не запрашивали");
  const link = mail.Text.match(
    /http:\/\/127\.0\.0\.1:3003\/kk\/verify-email#token=[a-f0-9]+/,
  )?.[0];
  if (!link) throw new Error("В письме нет казахской ссылки подтверждения.");
  await page.goto(link);
  await page.getByRole("button", { name: T("Подтвердить email") }).click();
  await expect(page.getByRole("status")).toContainText(
    T("Email подтверждён. Теперь можно войти."),
  );

  // Вход из казахской версии ведёт в казахский кабинет: «Первые шаги».
  await page.goto("/kk/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel(T("Пароль"), { exact: true }).fill(password);
  await page.getByRole("button", { name: T("Войти"), exact: true }).click();
  await expect(page).toHaveURL(`${origin}/kk/teacher`);
  await expect(
    page.getByRole("heading", { level: 1, name: T("Мои группы") }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: T("Первые шаги") }),
  ).toBeVisible();
  await expect(page.locator("main")).toContainText(T("Добавьте телефон"));

  // Форма группы: подписи и проверка полей в браузере — по-казахски.
  await page.goto("/kk/teacher/groups/new");
  await expect(
    page.getByRole("heading", { name: T("Новая группа") }),
  ).toBeVisible();
  await expect(
    page.getByText(
      T("Для публикации группы добавьте свой контактный телефон."),
    ),
  ).toBeVisible();
  await expect(page.getByLabel(T("Описание программы"))).toBeVisible();
  await page
    .getByRole("button", { name: T("Сохранить черновик"), exact: true })
    .click();
  // Сообщение формы, а не объявление маршрута Next (у него тоже role="alert").
  const notice = page
    .getByRole("alert")
    .filter({ hasText: T("название (5–120 символов)") });
  await expect(notice).toContainText(
    T("Проверьте поля: {fields}.").split("{fields}")[0]!.trim(),
  );

  // Платежи Synyp.
  await page.goto("/kk/teacher/finance");
  await expect(page.locator("h1")).toContainText(T("Мои платежи Synyp"));
  await expect(
    page.getByRole("heading", { name: T("Ведомости и банковские переводы") }),
  ).toBeVisible();
  await expect(page.locator("main")).toContainText(
    T(
      "Ведомостей пока нет. Подтверждённая комиссия появится после проверки оплат и выпуска ведомости.",
    ),
  );
});

test("SEO04 подборки «предмет онлайн» и подготовка к экзамену: разметка, ссылки, казахская версия", async ({
  page,
}) => {
  // Фикстура: группы 1, 5 и 9 — онлайн, направление «Математика», экзамен (после
  // seedTaxonomies — «ЕНТ»). С середины набора сервер работает без демо-режима: на время
  // теста эти группы и их преподаватель обычные (как в GROW01), потом всё возвращается.
  const slugs = ["demo-lesson-1", "demo-lesson-5", "demo-lesson-9"];
  const fixture = await db.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-1" },
    include: { publishedRevision: { include: { subject: true, exam: true } } },
  });
  const subject = fixture.publishedRevision!.subject;
  const exam = fixture.publishedRevision!.exam!;
  const examKk = kk[exam.name] ?? exam.name;
  await db.group.updateMany({
    where: { slug: { in: slugs } },
    data: { isDemo: false },
  });
  await db.teacherProfile.update({
    where: { userId: fixture.teacherId },
    data: { isDemo: false },
  });
  try {
    const escape = (text: string) =>
      text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const h1 = page.getByRole("heading", { level: 1 });
    const structured = async () =>
      (
        await page
          .locator('script[type="application/ld+json"]')
          .allTextContents()
      ).map((text) => JSON.parse(text));

    // «Предмет онлайн»: заголовок, советы, разметка крошек, списка групп и вопросов.
    expect(
      (await page.goto(`/subjects/${subject.slug}/online`))?.status(),
    ).toBe(200);
    await expect(h1).toContainText(`${subject.name} онлайн`);
    await expect(
      page.getByRole("heading", { name: "Как выбрать группу" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Что спросить у преподавателя" }),
    ).toBeVisible();
    const data = await structured();
    expect(data.map((d) => d["@type"])).toEqual(
      expect.arrayContaining(["BreadcrumbList", "ItemList", "FAQPage"]),
    );
    const list = data.find((d) => d["@type"] === "ItemList");
    expect(list.itemListElement.length).toBeGreaterThan(0);
    for (const item of list.itemListElement)
      expect(item.url).toMatch(
        new RegExp(`^${escape(origin)}/groups/[a-z0-9-]+$`),
      );
    const crumbs = data
      .find((d) => d["@type"] === "BreadcrumbList")
      .itemListElement.map((i: { item: string }) => i.item);
    expect(crumbs[0]).toBe(`${origin}/`);
    expect(crumbs.at(-1)).toBe(`${origin}/subjects/${subject.slug}/online`);
    // noindex ниже трёх групп и в демо-режиме проверяет tests/seo-pages.test.ts.
    await page.setViewportSize({ width: 375, height: 812 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.setViewportSize({ width: 1440, height: 900 });

    // Подготовка к экзамену: ссылка на онлайн-группы, крошки обратно.
    await page.goto(`/exams/${exam.slug}`);
    await expect(h1).toContainText(`Подготовка к ${exam.name}`);
    await page
      .getByRole("link", {
        name: new RegExp(`^Подготовка к ${escape(exam.name)} онлайн`),
      })
      .click();
    await expect(page).toHaveURL(new RegExp(`/exams/${exam.slug}/online$`));
    await expect(h1).toContainText(`Подготовка к ${exam.name} онлайн`);
    await expect(
      page
        .getByRole("navigation", { name: "Хлебные крошки" })
        .getByRole("link", { name: `Подготовка к ${exam.name}` }),
    ).toHaveAttribute("href", `/exams/${exam.slug}`);
    expect(
      (await page.goto(`/exams/${exam.slug}/no-such-city`))?.status(),
    ).toBe(404);
    expect(
      (await page.goto(`/exams/${exam.slug}?utm_source=x&x=1`))?.status(),
    ).toBe(404);

    // Казахская версия: язык, канонический адрес, ссылки внутри /kk.
    await page.goto(`/kk/exams/${exam.slug}`);
    await expect(page.locator("html")).toHaveAttribute("lang", "kk");
    await expect(h1).toContainText(`${examKk} бойынша дайындық`);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `${origin}/kk/exams/${exam.slug}`,
    );
    await expect(
      page
        .getByRole("navigation", { name: kk["Хлебные крошки"] })
        .getByRole("link", { name: kk["Каталог"] }),
    ).toHaveAttribute("href", "/kk/groups");

    // Перелинковка: подборки на главной и в каталоге.
    for (const path of ["/", "/groups"]) {
      await page.goto(path);
      await expect(
        page
          .getByRole("navigation", { name: "Популярные подборки" })
          .getByRole("link", {
            name: new RegExp(`^${escape(subject.name)} онлайн`),
          }),
      ).toHaveAttribute("href", `/subjects/${subject.slug}/online`);
    }
  } finally {
    await db.group.updateMany({
      where: { slug: { in: slugs } },
      data: { isDemo: true },
    });
    await db.teacherProfile.update({
      where: { userId: fixture.teacherId },
      data: { isDemo: true },
    });
  }
});

import { writeFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "./test";
import { db } from "../src/lib/db";
import { sendPendingMail } from "../src/modules/notifications/outbox";
import { startServer, stopServer } from "./server";
import { guard } from "./guard";
guard();

/*
 * Доступность ключевых страниц (WCAG 2.2 A/AA по axe-core): публичные страницы гостя,
 * кабинеты родителя и преподавателя, версии /kk; экран 1440 и 375 px. Проверяется с
 * «уменьшить движение»: иначе axe застаёт блоки посреди появления и считает контраст
 * полупрозрачного текста. Плюс то, чего axe не видит: нет горизонтальной прокрутки,
 * у ссылки «Перейти к содержимому» есть цель, фокус с клавиатуры виден и не прячется
 * под закреплённой шапкой.
 *
 * A11Y_REPORT=<файл> — не падать, а записать все нарушения в JSON (для замера).
 */
const password = "Synthetic-QA-only-password-2026";
const parent = "qa-a11y-parent@example.test",
  teacher = "qa-a11y-teacher@example.test";
const report = process.env.A11Y_REPORT;
const found: Record<string, unknown>[] = [];
const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const publicPaths = [
  "/",
  "/groups",
  "/groups?format=ONLINE&sort=price-asc",
  "/groups/demo-lesson-3",
  "/groups/demo-lesson-3/apply",
  "/teachers/demo-teacher",
  "/for-teachers",
  "/help",
  "/login",
  "/register",
  "/forgot-password",
];
const viewports = [
  { width: 1440, height: 900 },
  { width: 375, height: 812 },
];

async function audit(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("load");
  const where = `${path} @${page.viewportSize()?.width}`;
  const result = await new AxeBuilder({ page }).withTags(tags).analyze();
  const violations = result.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.map((n) => ({
      target: n.target.join(" "),
      summary: n.failureSummary,
    })),
  }));
  const layout = await page.evaluate(() => ({
    overflow:
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
    main: !!document.getElementById("main"),
    h1: document.querySelectorAll("h1").length,
  }));
  if (report) {
    found.push({ where, violations, ...layout });
    return;
  }
  expect(violations, where).toEqual([]);
  expect(
    layout.overflow,
    `${where}: горизонтальная прокрутка`,
  ).toBeLessThanOrEqual(0);
  expect(layout.main, `${where}: нет #main для «Перейти к содержимому»`).toBe(
    true,
  );
  expect(layout.h1, `${where}: один заголовок h1`).toBe(1);
}

/** Tab по странице: у каждого элемента в фокусе видна рамка, и шапка его не закрывает. */
async function keyboard(page: Page, path: string, steps = 25) {
  await page.goto(path);
  const problems: string[] = [];
  for (let i = 0; i < steps; i++) {
    await page.keyboard.press("Tab");
    const measure = () =>
      page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        // Рамка может быть у обёртки поля (поиск на главной обводится целиком).
        let outlined = false;
        for (
          let node: Element | null = el, up = 0;
          node && up < 3 && !outlined;
          node = node.parentElement, up++
        ) {
          const s = getComputedStyle(node);
          outlined =
            s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0;
        }
        // WCAG 2.4.11: элемент в фокусе не закрыт целиком (закреплённой шапкой и др.) —
        // хотя бы одна точка из центра и углов принадлежит ему самому.
        const points = [
          [0.5, 0.5],
          [0.1, 0.1],
          [0.9, 0.1],
          [0.1, 0.9],
          [0.9, 0.9],
        ].map(([x, y]) =>
          document.elementFromPoint(
            rect.left + rect.width * x!,
            rect.top + rect.height * y!,
          ),
        );
        const visible = points.some(
          (hit) => hit && (hit === el || el.contains(hit) || hit.contains(el)),
        );
        return {
          name: (el.getAttribute("aria-label") || el.textContent || el.tagName)
            .trim()
            .slice(0, 40),
          outline: outlined,
          ring: style.boxShadow !== "none",
          hidden: !visible,
        };
      });
    let state = await measure();
    // Safari докручивает страницу к элементу плавно: закрытым считается только то,
    // что осталось закрытым после прокрутки.
    if (state?.hidden) {
      await page.waitForTimeout(600);
      state = await measure();
    }
    if (!state) continue;
    if (!state.outline && !state.ring)
      problems.push(`${path}: не видно фокуса «${state.name}»`);
    if (state.hidden)
      problems.push(`${path}: фокус «${state.name}» закрыт другим блоком`);
  }
  if (report) found.push({ where: `keyboard ${path}`, problems });
  else expect(problems).toEqual([]);
}

async function signUp(page: Page, email: string, role: "PARENT" | "TEACHER") {
  await page.goto("/register");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel(/Пароль/).fill(password);
  await page.getByLabel("Тип аккаунта").selectOption(role);
  if (role === "TEACHER")
    await page.getByLabel("Публичное имя").fill("Проверка Доступности");
  await page.locator('[name="consent"]').check();
  await page.getByRole("button", { name: "Создать аккаунт" }).click();
  await expect(page.getByRole("status")).not.toBeEmpty();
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
    /http:\/\/127\.0\.0\.1:3003\/verify-email#token=[a-f0-9]+/,
  )?.[0];
  if (!link) throw new Error("В тестовом письме нет ссылки подтверждения.");
  await page.goto(link);
  await page.getByRole("button", { name: "Подтвердить email" }).click();
  await expect(page.getByRole("status")).toContainText("Email подтверждён");
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/(parent|teacher)$/);
}

/** Демо-группы закрыты для заявок: на время проверки группа 3 — обычная. */
async function openGroup<T>(run: () => Promise<T>) {
  const g = await db.group.findUniqueOrThrow({
    where: { slug: "demo-lesson-3" },
  });
  await db.group.update({ where: { id: g.id }, data: { isDemo: false } });
  await db.teacherProfile.update({
    where: { userId: g.teacherId },
    data: { isDemo: false },
  });
  try {
    return await run();
  } finally {
    await db.group.update({ where: { id: g.id }, data: { isDemo: true } });
    await db.teacherProfile.update({
      where: { userId: g.teacherId },
      data: { isDemo: true },
    });
  }
}

test.beforeAll(async () => {
  await startServer();
});
test.beforeEach(async ({ page }) => {
  test.setTimeout(240000);
  await page.emulateMedia({ reducedMotion: "reduce" });
});
test.afterAll(async () => {
  await stopServer();
  await db.$disconnect();
  if (report) writeFileSync(report, JSON.stringify(found, null, 2));
});

test("AX01 публичные страницы: WCAG 2.2 AA, 1440 и 375 px, ru и kk", async ({
  page,
}) => {
  await openGroup(async () => {
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      for (const path of publicPaths) {
        await audit(page, path);
        await audit(page, "/kk" + (path === "/" ? "" : path));
      }
    }
  });
});

test("AX02 кабинет родителя", async ({ page }) => {
  await signUp(page, parent, "PARENT");
  await openGroup(async () => {
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      for (const path of [
        "/parent",
        "/parent/reviews",
        "/parent/apply/demo-lesson-3",
        "/account",
        "/kk/parent",
      ])
        await audit(page, path);
    }
  });
});

test("AX03 кабинет преподавателя", async ({ page }) => {
  await signUp(page, teacher, "TEACHER");
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    for (const path of [
      "/teacher",
      "/teacher/groups/new",
      "/teacher/applications",
      "/teacher/finance",
      "/teacher/reviews",
      "/account",
      "/kk/teacher",
      "/kk/teacher/groups/new",
    ])
      await audit(page, path);
  }
});

test("AX04 клавиатура: фокус виден и не прячется под шапкой", async ({
  page,
  browserName,
}) => {
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    for (const path of [
      "/",
      "/groups",
      "/groups/demo-lesson-2",
      "/for-teachers",
    ])
      await keyboard(page, path, viewport.width < 768 ? 20 : 40);
  }
  // «Перейти к содержимому» — первая остановка Tab, видна и ведёт в #main.
  await page.goto("/groups");
  const skip = page.getByRole("link", { name: "Перейти к содержимому" });
  // Safari по умолчанию не ставит Tab на ссылки (на Mac — Option+Tab), а WebKit из
  // Playwright для Windows не делает этого и с Option: там фокус ставится напрямую.
  if (browserName === "webkit") await skip.focus();
  else await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#main$/);
});

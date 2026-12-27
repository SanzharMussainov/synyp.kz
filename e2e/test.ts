import { test as base, expect, type Page } from "@playwright/test";
export { expect };
export type { BrowserContext, Page } from "@playwright/test";

/**
 * После сохранения страница сама перечитывает данные (`router.refresh()`). Safari и
 * Firefox обрывают этот запрос при `page.goto()` раньше события `pagehide`, и Next.js
 * отвечает на обрыв полной загрузкой прежнего адреса — переход сценария отменяется.
 * Человек так быстро адрес не набирает, поэтому в этих движках сценарий сначала ждёт,
 * пока страница договорит с сервером. В Chromium порядок прежний, без ожиданий.
 */
function settleBeforeNavigation(page: Page) {
  const pending = new Set<unknown>();
  let changed = Date.now();
  page.on("request", (request) => {
    pending.add(request);
    changed = Date.now();
  });
  const done = (request: unknown) => {
    pending.delete(request);
    changed = Date.now();
  };
  page.on("requestfinished", done);
  page.on("requestfailed", done);
  const settled = async () => {
    const limit = Date.now() + 2000;
    while (
      Date.now() < limit &&
      (pending.size > 0 || Date.now() - changed < 250)
    )
      await new Promise((resolve) => setTimeout(resolve, 50));
    pending.clear();
  };
  const goto = page.goto.bind(page);
  const reload = page.reload.bind(page);
  page.goto = async (...args) => {
    await settled();
    return goto(...args);
  };
  page.reload = async (...args) => {
    await settled();
    return reload(...args);
  };
}

export const test = base.extend({
  page: async ({ page, browserName }, run, info) => {
    if (browserName !== "chromium") {
      settleBeforeNavigation(page);
      // Ожидания и сами движки медленнее; сценарии с собственным сроком задают его сами.
      info.setTimeout(info.timeout * 3);
    }
    await run(page);
  },
});

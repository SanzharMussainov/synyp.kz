import assert from "node:assert/strict";

const baseUrl = process.env.SMOKE_BASE_URL || "http://127.0.0.1:3000";
const response = await fetch(baseUrl);
assert.equal(response.status, 200, "Главная должна отвечать HTTP 200");
const html = await response.text();
assert.match(html, /<html[^>]*lang="ru"/, "Язык страницы — русский");
assert.match(
  html,
  /Новые знания/,
  "Заголовок должен присутствовать в серверном HTML",
);
assert.match(html, /action="\/groups"/, "Поиск ведёт в каталог");
assert.match(html, /rel="canonical"/, "Есть canonical");
assert.equal(response.headers.get("x-powered-by"), null);
const missing = await fetch(new URL("/missing-phase-one-page", baseUrl));
assert.equal(missing.status, 404, "Несуществующая страница возвращает 404");
assert.match(await missing.text(), /Страница не найдена/);
console.log(
  "PASS: HTTP 200, русский SSR, поиск, canonical, заголовки и русская HTTP 404.",
);

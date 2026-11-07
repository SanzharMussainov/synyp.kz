// Только синтетический локальный сценарий через реальный Next.js HTTP-сервер.
import assert from "node:assert/strict";
import { randomUUID, createDecipheriv } from "node:crypto";
import { db } from "../src/lib/db";
import { sendPendingMail } from "../src/modules/notifications/outbox";
import { classifyDatabase } from "../src/lib/db-target";
const origin = process.env.APP_ORIGIN || "http://127.0.0.1:3000";
if (
  !origin.startsWith("http://127.0.0.1:") ||
  process.env.SMTP_MODE !== "local"
)
  throw new Error("Только локальная проверка.");
// The scenario registers a user and sends the whole outbox: never against a working
// database or the main local app. Run it through `npm run test:http` only.
if (
  process.env.RUN_DB_TESTS !== "1" ||
  !classifyDatabase(process.env.DATABASE_URL).loopbackTest ||
  !["http://127.0.0.1:3002", "http://127.0.0.1:3003"].includes(origin)
)
  throw new Error(
    "HTTP-сценарий разрешён только через npm run test:http: synyp_test на 127.0.0.1:5434 и тестовый сервер 127.0.0.1:3002.",
  );
const email = `http-${randomUUID()}@example.test`;
const password = `Test-${randomUUID()}`;
async function post(action: string, body: unknown, cookie = "") {
  return fetch(`${origin}/api/auth/${action}`, {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      Cookie: cookie,
    },
    body: JSON.stringify(body),
    redirect: "manual",
  });
}
try {
  for (const path of [
    "/register",
    "/login",
    "/forgot-password",
    "/privacy",
    "/terms",
  ])
    assert.equal((await fetch(origin + path)).status, 200);
  assert.equal(
    (await fetch(`${origin}/account`, { redirect: "manual" })).status,
    307,
  );
  assert.equal(
    (await post("register", { email, password, role: "PARENT", consent: true }))
      .status,
    200,
  );
  const rows = await db.outboxMessage.findMany({
    where: { sentAt: null },
    orderBy: { createdAt: "desc" },
  });
  let token: string | undefined;
  for (const row of rows) {
    const [iv, tag, data] = row.encryptedPayload
      .split(".")
      .map((part) => Buffer.from(part, "base64"));
    if (!iv || !tag || !data) continue;
    const cipher = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(process.env.MAIL_ENCRYPTION_KEY!, "hex"),
      iv,
    );
    cipher.setAuthTag(tag);
    const message = JSON.parse(
      Buffer.concat([cipher.update(data), cipher.final()]).toString(),
    );
    if (message.to === email) {
      token = message.text.match(/#token=([a-f0-9]{64})/)?.[1];
      break;
    }
  }
  assert.ok(token);
  await sendPendingMail();
  assert.equal((await post("verify-email", { token })).status, 200);
  const response = await post("login", { email, password });
  assert.equal(response.status, 200);
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  assert.ok(cookie);
  const account = await fetch(`${origin}/account`, {
    headers: { Cookie: cookie },
  });
  assert.equal(account.status, 200);
  assert.match(await account.text(), /Мой профиль/);
  assert.equal(
    (await fetch(`${origin}/parent`, { headers: { Cookie: cookie } })).status,
    200,
  );
  const forbidden = await fetch(`${origin}/admin`, {
    headers: { Cookie: cookie },
  });
  assert.equal(forbidden.status, 403);
  assert.match(await forbidden.text(), /Доступ запрещён/);
  assert.equal((await post("logout", {}, cookie)).status, 200);
  assert.equal(
    (
      await fetch(`${origin}/account`, {
        headers: { Cookie: cookie },
        redirect: "manual",
      })
    ).status,
    307,
  );
  console.log(
    "PASS: страницы, регистрация HTTP, локальная почта, подтверждение, вход, профиль, роли, выход. Создан один синтетический аккаунт.",
  );
} catch {
  console.error("HTTP auth smoke не прошёл; приватные значения скрыты.");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}

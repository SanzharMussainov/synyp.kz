import { afterEach, beforeEach, expect, it } from "vitest";
import { describeError, originError } from "../src/modules/auth/error-help";
import { supportEmail } from "../src/lib/support";

const saved = { ...process.env };
beforeEach(() => {
  process.env.AUTH_SECRET = "synthetic-test-secret-that-is-longer-than-32";
  process.env.APP_ORIGIN = "http://127.0.0.1:3001";
  delete process.env.SUPPORT_EMAIL;
});
afterEach(() => {
  process.env = { ...saved };
});

it("ERR-HELP: ошибка адреса называет основной адрес сайта и остаётся отказом 403", () => {
  const error = originError();
  expect(error.status).toBe(403);
  expect(error.message).toContain("http://127.0.0.1:3001");
  expect(error.message).toContain("повторите действие");
});

it("ERR-HELP: общие ошибки получают указание, что делать; конкретные не меняются", () => {
  expect(describeError(401, "Войдите в аккаунт.")).toContain("войдите снова");
  expect(describeError(403, "Доступ запрещён.")).toContain("нужный аккаунт");
  expect(describeError(413, "Запрос слишком большой.")).toContain("Сократите");
  expect(describeError(400, "Укажите причину.")).toBe("Укажите причину.");
  expect(describeError(409, "Сначала сохраните черновик группы.")).toBe(
    "Сначала сохраните черновик группы.",
  );
});

it("ERR-HELP: сбой сервера и техническая ошибка направляют в поддержку или на «Помощь»", () => {
  expect(describeError(500, "Не удалось выполнить действие.")).toContain(
    "«Помощь»",
  );
  expect(describeError(415, "Требуется JSON.")).toContain("«Помощь»");
  process.env.SUPPORT_EMAIL = "help@example.test";
  expect(describeError(503, "Операция временно недоступна.")).toContain(
    "help@example.test",
  );
});

it("ERR-HELP: адрес поддержки принимается только как обычный email", () => {
  for (const bad of ["", "not-an-email", "a@b", "<x@y.z>", "a b@c.d"]) {
    process.env.SUPPORT_EMAIL = bad;
    expect(supportEmail()).toBeNull();
  }
  process.env.SUPPORT_EMAIL = " help@example.test ";
  expect(supportEmail()).toBe("help@example.test");
});

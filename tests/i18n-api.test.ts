import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as contributionPost } from "@/app/api/contributions/route";
import { api } from "@/i18n/kk/api";
import { teacher } from "@/i18n/kk/teacher";
import { teacherClient } from "@/i18n/kk/teacher.client";
import { LANG_HINT, requestLocale } from "@/i18n/locale";
import { handleGuestApplication } from "@/modules/applications/guest-http";
import { handleApplications } from "@/modules/applications/http";
import { describeError, originError } from "@/modules/auth/error-help";
import { handleAuth } from "@/modules/auth/http";
import { handleTeaching } from "@/modules/teaching/http";
import { handleFinance } from "@/modules/finance/http";
import { groupFieldErrors } from "@/modules/teaching/validation";
import { queueToken } from "@/modules/notifications/outbox";
import { i18n } from "@/i18n/locale";
import { createDecipheriv } from "node:crypto";

// Сообщения API на языке формы (docs/I18N.md, п. 9). База данных не нужна: проверяются
// только ветки, которые отвечают до первого запроса к ней (метод, Origin, тип и размер
// тела, разбор JSON и схемы гостевой заявки). Если ветка всё же дойдёт до базы,
// заглушка ниже бросит ошибку и тест упадёт, а не подключится к PostgreSQL.
vi.mock("@/lib/db", () => {
  const refuse = () => {
    throw new Error("Тест без базы данных: обращение к db запрещено.");
  };
  return { db: new Proxy({}, { get: () => refuse }) };
});

const origin = "http://127.0.0.1:3001";
const saved = { ...process.env };
beforeEach(() => {
  process.env.AUTH_SECRET = "synthetic-test-secret-that-is-longer-than-32";
  process.env.APP_ORIGIN = origin;
  delete process.env.SUPPORT_EMAIL;
});
afterEach(() => {
  process.env = { ...saved };
});

/** Казахский перевод из словаря кабинета преподавателя (этап 2). */
function teacherKk(text: string) {
  const value = teacher[text] ?? teacherClient[text];
  if (!value) throw new Error(`Нет казахского перевода: ${text}`);
  return value;
}

/** Казахский перевод из словаря API; нет перевода — тест падает. */
function kk(text: string, vars: Record<string, string> = {}) {
  const value = api[text];
  if (!value) throw new Error(`Нет казахского перевода: ${text}`);
  return Object.entries(vars).reduce(
    (result, [name, v]) => result.replace(`{${name}}`, v),
    value,
  );
}
const join = (...parts: string[]) => parts.join(" ");

const ru = {
  origin: `Запрос отклонён: сайт открыт не по основному адресу. Откройте ${origin} и повторите действие там.`,
  method: "Метод не поддерживается.",
  json: "Требуется JSON.",
  large: "Запрос слишком большой.",
  bad: "Некорректный запрос.",
  technical:
    "Это ошибка страницы, а не ваших данных: обновите страницу и повторите.",
  tooLarge: "Сократите текст или выберите файл меньшего размера.",
  help: "Если ошибка повторяется, откройте страницу «Помощь».",
  mail: "Если ошибка повторяется, напишите на {email}: что вы делали, адрес страницы и время ошибки.",
};
const originKey =
  "Запрос отклонён: сайт открыт не по основному адресу. Откройте {origin} и повторите действие там.";

function request(
  path: string,
  init: {
    method?: string;
    lang?: string;
    origin?: string;
    type?: string;
    length?: string;
    body?: string;
  } = {},
) {
  const headers = new Headers();
  if (init.lang) headers.set(LANG_HINT, init.lang);
  headers.set("origin", init.origin ?? origin);
  headers.set("content-type", init.type ?? "application/json");
  if (init.length) headers.set("content-length", init.length);
  return new Request(origin + path, {
    method: init.method ?? "POST",
    headers,
    body: init.body,
  });
}
async function answer(response: Response) {
  const { message } = (await response.json()) as { message: string };
  return { status: response.status, message };
}

describe("i18n API: язык запроса", () => {
  it("I18N-API: казахский только по заголовку kk, иначе русский", () => {
    const withLang = (value?: string) =>
      requestLocale(
        new Request(origin, {
          headers: value === undefined ? {} : { [LANG_HINT]: value },
        }),
      );
    expect(LANG_HINT).toBe("x-synyp-lang");
    expect(withLang("kk")).toBe("kk");
    expect(withLang()).toBe("ru");
    expect(withLang("ru")).toBe("ru");
    expect(withLang("en")).toBe("ru");
    expect(withLang("kk, ru")).toBe("ru");
  });
});

describe("i18n API: describeError и originError", () => {
  it("I18N-API: без языка текст прежний русский, ru — то же самое", () => {
    expect(describeError(401, "Войдите в аккаунт.")).toBe(
      "Войдите в аккаунт. Сессия могла истечь: войдите снова и повторите действие.",
    );
    expect(describeError(415, ru.json)).toBe(
      join(ru.json, ru.technical, ru.help),
    );
    expect(describeError(400, "Укажите причину.")).toBe("Укажите причину.");
    for (const [status, message] of [
      [401, "Войдите в аккаунт."],
      [403, "Доступ запрещён."],
      [413, "Превышен размер запроса."],
      [500, "Операция временно недоступна. Повторите позже."],
    ] as const)
      expect(describeError(status, message, "ru")).toBe(
        describeError(status, message),
      );
  });

  it("I18N-API: по-казахски переведены сообщение, совет и фраза о поддержке", () => {
    expect(describeError(401, "Войдите в аккаунт.", "kk")).toBe(
      join(
        kk("Войдите в аккаунт."),
        kk("Сессия могла истечь: войдите снова и повторите действие."),
      ),
    );
    expect(describeError(403, "Недостаточно прав доступа.", "kk")).toBe(
      join(
        kk("Недостаточно прав доступа."),
        kk(
          "Действие доступно только владельцу записи или другой роли. Проверьте, что вы вошли в нужный аккаунт.",
        ),
      ),
    );
    const json = describeError(415, ru.json, "kk");
    expect(json).toBe(join(kk(ru.json), kk(ru.technical), kk(ru.help)));
    expect(json).toContain("«Көмек»");
    for (const part of [ru.json, ru.technical, ru.help])
      expect(json).not.toContain(part);
    expect(describeError(400, "Укажите причину.", "kk")).toBe(
      kk("Укажите причину."),
    );
  });

  it("I18N-API: адрес поддержки подставляется в казахскую и русскую фразу", () => {
    process.env.SUPPORT_EMAIL = "help@example.test";
    const message = "Операция временно недоступна. Повторите позже.";
    expect(describeError(503, message)).toBe(
      join(message, ru.mail.replace("{email}", "help@example.test")),
    );
    const text = describeError(503, message, "kk");
    expect(text).toBe(
      join(kk(message), kk(ru.mail, { email: "help@example.test" })),
    );
    expect(text).toContain("help@example.test");
    expect(text).not.toContain("{email}");
  });

  it("I18N-API: сообщение без перевода остаётся русским, совет переводится", () => {
    // Фразы нет в словаре: она остаётся русской, а совет переводится.
    const plain = "Синтетическое сообщение без перевода.";
    expect(describeError(400, plain, "kk")).toBe(plain);
    expect(describeError(500, plain, "kk")).toBe(join(plain, kk(ru.help)));
  });

  it("I18N-API: решения администратора по финансам переводятся (этап 3)", () => {
    const admin = "Укажите основание решения.";
    // Перевод — в словаре администрирования (src/i18n/kk/admin.ts).
    expect(describeError(400, admin, "kk")).toBe(
      "Шешімнің негізін көрсетіңіз.",
    );
  });

  it("I18N-API: ошибки кабинета преподавателя переводятся (этап 2)", () => {
    const message = "Сначала сохраните черновик группы.";
    expect(describeError(409, message)).toBe(message);
    expect(describeError(409, message, "kk")).toBe(teacherKk(message));
  });

  it("I18N-API: ошибка адреса — 403 с основным адресом на обоих языках", () => {
    expect(originError().message).toBe(ru.origin);
    expect(originError("ru").message).toBe(ru.origin);
    const error = originError("kk");
    expect(error.status).toBe(403);
    expect(error.message).toBe(kk(originKey, { origin }));
    expect(error.message).toContain(origin);
  });
});

describe("i18n API: ответы обработчиков без базы", () => {
  it("I18N-API: заглушка базы отказывает любому запросу", async () => {
    const { db } = await import("@/lib/db");
    expect(() => db.$queryRaw`SELECT 1`).toThrow("без базы данных");
  });

  const technical = (lang?: string) =>
    lang
      ? join(kk(ru.bad), kk(ru.technical), kk(ru.help))
      : join(ru.bad, ru.technical, ru.help);

  it("I18N-API: вход и аккаунт — метод, адрес, тип и размер запроса", async () => {
    expect(
      await answer(
        await handleAuth(request("/api/auth/x", { method: "GET" }), "x"),
      ),
    ).toEqual({ status: 404, message: "Страница не найдена." });
    expect(
      await answer(
        await handleAuth(
          request("/api/auth/x", { method: "GET", lang: "kk" }),
          "x",
        ),
      ),
    ).toEqual({ status: 404, message: kk("Страница не найдена.") });

    for (const lang of [undefined, "kk"]) {
      const t = (text: string) => (lang ? kk(text) : text);
      const call = (init: Parameters<typeof request>[1]) =>
        handleAuth(request("/api/auth/login", { lang, ...init }), "login").then(
          answer,
        );
      expect(await call({ method: "PUT" })).toEqual({
        status: 405,
        message: t(ru.method),
      });
      expect(
        await call({ origin: "http://localhost:3001", body: "{}" }),
      ).toEqual({
        status: 403,
        message: lang ? kk(originKey, { origin }) : ru.origin,
      });
      expect(await call({ type: "text/plain", body: "{}" })).toEqual({
        status: 415,
        message: join(t(ru.json), t(ru.technical), t(ru.help)),
      });
      expect(await call({ length: "9000", body: "{}" })).toEqual({
        status: 413,
        message: join(t(ru.large), t(ru.tooLarge)),
      });
    }
  });

  it("I18N-API: заявки родителя — метод и адрес", async () => {
    for (const lang of [undefined, "kk"]) {
      const t = (text: string) => (lang ? kk(text) : text);
      expect(
        await answer(
          await handleApplications(
            request("/api/applications", { method: "GET", lang }),
          ),
        ),
      ).toEqual({ status: 405, message: t(ru.method) });
      expect(
        await answer(
          await handleApplications(
            request("/api/applications", {
              lang,
              origin: "https://evil.example",
              body: "{}",
            }),
          ),
        ),
      ).toEqual({
        status: 403,
        message: lang ? kk(originKey, { origin }) : ru.origin,
      });
    }
  });

  it("I18N-API: гостевая заявка — разбор запроса и поля формы", async () => {
    const valid = {
      groupId: randomUUID(),
      revisionId: randomUUID(),
      requestId: randomUUID(),
      educationLevelId: "",
      name: "Айгерим",
      phone: "+7 700 000 00 95",
      consent: true,
      website: "",
    };
    for (const lang of [undefined, "kk"]) {
      const t = (text: string) => (lang ? kk(text) : text);
      const call = (init: Parameters<typeof request>[1]) =>
        handleGuestApplication(
          request("/api/guest-applications", { lang, ...init }),
        ).then(answer);
      const form = (change: Record<string, unknown>) =>
        call({ body: JSON.stringify({ ...valid, ...change }) });

      expect(await call({ method: "GET" })).toEqual({
        status: 405,
        message: t(ru.method),
      });
      expect(
        await call({ origin: "http://localhost:3001", body: "{}" }),
      ).toEqual({
        status: 403,
        message: lang ? kk(originKey, { origin }) : ru.origin,
      });
      expect(await call({ type: "text/plain", body: "{}" })).toEqual({
        status: 415,
        message: join(t(ru.json), t(ru.technical), t(ru.help)),
      });
      expect(await call({ body: "x".repeat(5000) })).toEqual({
        status: 413,
        message: join(t(ru.large), t(ru.tooLarge)),
      });
      expect(await call({ body: "{не json" })).toEqual({
        status: 400,
        message: technical(lang),
      });
      // Схема отклоняет запрос до ограничителя частоты и базы.
      expect(await form({ consent: false })).toEqual({
        status: 400,
        message: t(
          "Отметьте согласие на передачу имени и телефона преподавателю.",
        ),
      });
      expect(await form({ name: "A1" })).toEqual({
        status: 400,
        message: t(
          "Имя: только буквы кириллицы или латиницы, пробел, дефис и апостроф — от 2 до 60 символов.",
        ),
      });
      expect(await form({ name: "Инста Айгерим" })).toEqual({
        status: 400,
        message: t(
          "Укажите только имя — без контактов и названий мессенджеров.",
        ),
      });
      expect(await form({ phone: "123" })).toEqual({
        status: 400,
        message: t(
          "Укажите полный телефон: +7 или 8 и ещё 10 цифр (например, +7 7XX XXX XX XX) либо международный номер с +.",
        ),
      });
      expect(await form({ phone: "" })).toEqual({
        status: 400,
        message: t("Укажите телефон."),
      });
      expect(await form({ extra: 1 })).toEqual({
        status: 400,
        message: t("Проверьте данные формы и отправьте её ещё раз."),
      });
    }
  });

  it("I18N-API: отзывы и фото — ошибка адреса", async () => {
    for (const lang of [undefined, "kk"])
      expect(
        await answer(
          await contributionPost(
            request("/api/contributions", {
              lang,
              origin: "http://localhost:3001",
              type: "multipart/form-data; boundary=x",
              body: "--x--",
            }),
          ),
        ),
      ).toEqual({
        status: 403,
        message: lang ? kk(originKey, { origin }) : ru.origin,
      });
  });
});

describe("i18n API: кабинет преподавателя и платежи Synyp (этап 2)", () => {
  it("I18N-API: группы и профиль — метод и адрес", async () => {
    for (const lang of [undefined, "kk"]) {
      const t = (text: string) => (lang ? kk(text) : text);
      expect(
        await answer(
          await handleTeaching(
            request("/api/teaching", { method: "GET", lang }),
          ),
        ),
      ).toEqual({ status: 405, message: t(ru.method) });
      expect(
        await answer(
          await handleTeaching(
            request("/api/teaching", {
              lang,
              origin: "http://localhost:3001",
              body: "{}",
            }),
          ),
        ),
      ).toEqual({
        status: 403,
        message: lang ? kk(originKey, { origin }) : ru.origin,
      });
    }
  });

  it("I18N-API: платежи Synyp — метод и адрес", async () => {
    for (const lang of [undefined, "kk"]) {
      const t = (text: string) => (lang ? kk(text) : text);
      expect(
        await answer(
          await handleFinance(request("/api/finance", { method: "PUT", lang })),
        ),
      ).toEqual({ status: 405, message: t(ru.method) });
      expect(
        await answer(
          await handleFinance(
            request("/api/finance", {
              lang,
              origin: "https://evil.example",
              body: "{}",
            }),
          ),
        ),
      ).toEqual({
        status: 403,
        message: lang ? kk(originKey, { origin }) : ru.origin,
      });
    }
  });

  it("I18N-API: поля формы группы — русский текст прежний, казахский из словаря", () => {
    const issues = [{ path: ["data", "title"] }, { path: ["schedule"] }];
    expect(groupFieldErrors(issues)).toBe(
      "Проверьте поля: название (5–120 символов); расписание: время окончания позже начала, без пересечений.",
    );
    expect(groupFieldErrors(issues, i18n("kk").t)).toBe(
      teacherKk("Проверьте поля: {fields}.").replace(
        "{fields}",
        [
          teacherKk("название (5–120 символов)"),
          teacherKk(
            "расписание: время окончания позже начала, без пересечений",
          ),
        ].join("; "),
      ),
    );
  });
});

describe("i18n: письмо со ссылкой на языке формы", () => {
  // Синтетический ключ очереди только для этого теста.
  const key = "11".repeat(32);
  function open(payload: string) {
    const [iv, tag, data] = payload
      .split(".")
      .map((part) => Buffer.from(part, "base64"));
    const cipher = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(key, "hex"),
      iv!,
    );
    cipher.setAuthTag(tag!);
    return JSON.parse(
      Buffer.concat([cipher.update(data!), cipher.final()]).toString("utf8"),
    ) as { to: string; subject: string; text: string };
  }
  async function letter(
    purpose: "VERIFY_EMAIL" | "RESET_PASSWORD",
    locale?: "ru" | "kk",
    next?: string,
  ) {
    process.env.MAIL_ENCRYPTION_KEY = key;
    let payload = "";
    const tx = {
      outboxMessage: {
        create: async ({ data }: { data: { encryptedPayload: string } }) => {
          payload = data.encryptedPayload;
        },
      },
    } as unknown as Parameters<typeof queueToken>[0];
    await queueToken(
      tx,
      randomUUID(),
      "user@example.test",
      "abc123",
      purpose,
      new Date(Date.now() + 60000),
      locale,
      next,
    );
    return open(payload);
  }

  it("I18N-MAIL: без языка — прежнее русское письмо и адрес без префикса", async () => {
    const mail = await letter("VERIFY_EMAIL");
    expect(mail.subject).toBe("synyp.kz: Подтвердите email");
    expect(mail.text).toContain(`${origin}/verify-email#token=abc123`);
    expect(mail.text).toContain("Если вы не запрашивали это письмо");
  });

  it("RETURN-02 адрес группы стоит в ссылке письма до секретного токена", async () => {
    const mail = await letter("VERIFY_EMAIL", "ru", "/parent/apply/gruppa-1");
    expect(mail.text).toContain(
      `${origin}/verify-email?next=%2Fparent%2Fapply%2Fgruppa-1#token=abc123`,
    );
  });

  it("I18N-MAIL: казахская форма — письмо и ссылка на /kk", async () => {
    const verify = await letter("VERIFY_EMAIL", "kk");
    expect(verify.subject).toBe("synyp.kz: " + teacherKk("Подтвердите email"));
    expect(verify.text).toContain(`${origin}/kk/verify-email#token=abc123`);
    expect(verify.text).not.toMatch(/Если вы не запрашивали/);
    const reset = await letter("RESET_PASSWORD", "kk");
    expect(reset.text).toContain(`${origin}/kk/reset-password#token=abc123`);
    expect(reset.subject).not.toContain("Восстановление пароля");
  });
});

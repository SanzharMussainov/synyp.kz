import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { prepareDestination } from "next/dist/shared/lib/router/utils/prepare-destination";
import nextConfig from "../next.config";
import { format, makeI18n, russianForm } from "@/i18n/core";
import { kk } from "@/i18n/kk";
import { kkClient } from "@/i18n/kk/client";
import { taxonomy } from "@/i18n/kk/taxonomy";
import { core } from "@/i18n/kk/core";
import { publicKk } from "@/i18n/kk/public";
import { publicClient } from "@/i18n/kk/public.client";
import { account } from "@/i18n/kk/account";
import { accountClient } from "@/i18n/kk/account.client";
import { content } from "@/i18n/kk/content";
import { api } from "@/i18n/kk/api";
import { teacher } from "@/i18n/kk/teacher";
import { teacherClient } from "@/i18n/kk/teacher.client";
import { seoKk } from "@/i18n/kk/seo";
import { admin, adminApi } from "@/i18n/kk/admin";
import { adminClient } from "@/i18n/kk/admin.client";
import { splitLocale, switchLocale, withLocale } from "@/i18n/paths";
import { registrationReturnPath, safeReturnPath } from "@/lib/return-path";

// Переведённые файлы по разделам (docs/I18N.md). Режим wrap — интерфейс: каждая русская
// строка стоит внутри t(), tn() или msg() либо помечена «i18n-ignore» в той же или
// предыдущей строке. Режим keys — сообщения API: каждая русская строка — ключ словаря
// (переводит её обработчик запроса). Новый публичный файл — добавить сюда.
const areas: Record<string, { mode: "wrap" | "keys"; files: string[] }> = {
  core: {
    mode: "wrap",
    files: [
      "src/app/layout.tsx",
      "src/components/navigation/language-switch.tsx",
      "src/components/catalog/landing.tsx",
      "src/app/opengraph-image.tsx",
      "src/app/groups/[slug]/opengraph-image.tsx",
    ],
  },
  public: {
    mode: "wrap",
    files: [
      "src/app/page.tsx",
      "src/app/groups/page.tsx",
      "src/app/groups/[slug]/page.tsx",
      "src/app/teachers/[slug]/page.tsx",
      "src/app/subjects/[slug]/page.tsx",
      "src/app/cities/[slug]/page.tsx",
      "src/app/subjects/[slug]/[city]/page.tsx",
      "src/app/subjects/[slug]/online/page.tsx",
      "src/app/exams/[slug]/page.tsx",
      "src/app/exams/[slug]/[city]/page.tsx",
      "src/app/exams/[slug]/online/page.tsx",
      "src/app/not-found.tsx",
      "src/app/forbidden.tsx",
      "src/app/error.tsx",
      "src/components/catalog/marketplace.tsx",
      "src/components/catalog/filters.tsx",
      "src/components/catalog/quick-filters.tsx",
      "src/components/catalog/share.tsx",
      "src/components/reviews/public.tsx",
      "src/components/reviews/badge.tsx",
      "src/components/ui/catalog-select.tsx",
    ],
  },
  account: {
    mode: "wrap",
    files: [
      "src/components/navigation/links.ts",
      "src/components/navigation/site-header.tsx",
      "src/components/navigation/mobile-navigation.tsx",
      "src/components/navigation/header-links.tsx",
      "src/components/navigation/account-menu.tsx",
      "src/components/navigation/cabinet-nav.tsx",
      "src/components/auth-form.tsx",
      "src/app/(auth)/layout.tsx",
      "src/app/(auth)/login/page.tsx",
      "src/app/(auth)/register/page.tsx",
      "src/app/(auth)/forgot-password/page.tsx",
      "src/app/(auth)/reset-password/page.tsx",
      "src/app/(auth)/verify-email/page.tsx",
      "src/app/(auth)/resend-verification/page.tsx",
      "src/components/applications/pages.tsx",
      "src/components/applications/forms.tsx",
      "src/modules/applications/presentation.ts",
      "src/app/groups/[slug]/apply/page.tsx",
      "src/app/parent/layout.tsx",
      "src/app/parent/page.tsx",
      "src/app/parent/applications/[id]/page.tsx",
      "src/app/parent/apply/[slug]/page.tsx",
      "src/app/parent/reviews/page.tsx",
      "src/components/reviews/dashboard.tsx",
      "src/components/reviews/form.tsx",
      "src/components/reviews/avatar.tsx",
      "src/modules/reviews/presentation.ts",
      "src/app/account/page.tsx",
      "src/components/account-form.tsx",
      "src/components/role-page.tsx",
      "src/components/ui/status-badge.tsx",
    ],
  },
  content: {
    mode: "wrap",
    files: [
      "src/app/for-teachers/page.tsx",
      "src/app/help/page.tsx",
      "src/components/legal/russian-only.tsx",
    ],
  },
  teacher: {
    mode: "wrap",
    files: [
      "src/app/teacher/layout.tsx",
      "src/app/teacher/page.tsx",
      "src/app/teacher/groups/new/page.tsx",
      "src/app/teacher/groups/[id]/page.tsx",
      "src/components/teaching/first-steps.tsx",
      "src/components/teaching/forms.tsx",
      "src/components/teaching/subject-select.tsx",
      "src/modules/teaching/presentation.ts",
      "src/modules/teaching/validation.ts",
      "src/components/finance/page.tsx",
      "src/components/finance/payment-steps.tsx",
      "src/components/finance/copy-button.tsx",
      "src/components/finance/form.tsx",
      "src/modules/finance/payment-view.ts",
    ],
  },
  admin: {
    mode: "wrap",
    files: [
      "src/app/admin/layout.tsx",
      "src/app/admin/page.tsx",
      "src/modules/admin/presentation.ts",
      "src/app/admin/finance/page.tsx",
      "src/app/admin/reviews/page.tsx",
      "src/components/admin/forms.tsx",
      "src/components/admin/stats.tsx",
      "src/app/account/mfa/page.tsx",
      "src/components/mfa-form.tsx",
    ],
  },
  api: {
    mode: "keys",
    files: [
      "src/modules/auth/error-help.ts",
      "src/modules/auth/rate-limit.ts",
      "src/modules/auth/http.ts",
      "src/modules/auth/service.ts",
      "src/modules/applications/http.ts",
      "src/modules/applications/guest-http.ts",
      "src/modules/applications/guest.ts",
      "src/modules/applications/service.ts",
      "src/modules/reviews/service.ts",
      "src/app/api/contributions/route.ts",
      "src/modules/teaching/http.ts",
      "src/modules/teaching/service.ts",
      "src/modules/finance/http.ts",
      "src/modules/finance/service.ts",
      "src/modules/notifications/outbox.ts",
      "src/modules/admin/http.ts",
      "src/modules/admin/service.ts",
      "src/modules/auth/mfa.ts",
      "src/modules/users/service.ts",
    ],
  },
};

const cyrillic = /[А-Яа-яЁё]/;
type Found = {
  file: string;
  line: number;
  text: string;
  client: boolean;
  kind: "key" | "bare";
};

function calleeName(call: ts.CallExpression) {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return "";
}

/** Русские строки файла: ключи перевода и строки вне перевода. */
function scan(file: string, mode: "wrap" | "keys") {
  const source = readFileSync(file, "utf8");
  const lines = source.split(/\r?\n/);
  const client = /^\s*["']use client["']/.test(source);
  const tree = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: Found[] = [];
  const lineOf = (node: ts.Node) =>
    tree.getLineAndCharacterOfPosition(node.getStart(tree)).line;
  // Участки «i18n-ignore-start … i18n-ignore-end» (например, блоки только для
  // администратора на общей странице) пропускаются целиком.
  const ranges: [number, number][] = [];
  let open = -1;
  lines.forEach((l, i) => {
    if (l.includes("i18n-ignore-start")) open = i;
    if (l.includes("i18n-ignore-end") && open >= 0) {
      ranges.push([open, i]);
      open = -1;
    }
  });
  const ignored = (node: ts.Node) => {
    const line = lineOf(node);
    return (
      ranges.some(([from, to]) => line >= from && line <= to) ||
      [lines[line], lines[line - 1]].some((l) => l?.includes("i18n-ignore"))
    );
  };
  // Позиция строки: ключ (t/msg — первый аргумент, translate — второй, tn — первая
  // форма), другая форма tn или строка вне перевода.
  const role = (node: ts.Node): "key" | "form" | "bare" => {
    const parent = node.parent;
    if (ts.isCallExpression(parent)) {
      const name = calleeName(parent);
      if (["t", "msg"].includes(name) && parent.arguments[0] === node)
        return "key";
      if (name === "translate" && parent.arguments[1] === node) return "key";
    }
    if (
      ts.isArrayLiteralExpression(parent) &&
      ts.isCallExpression(parent.parent) &&
      calleeName(parent.parent) === "tn" &&
      parent.parent.arguments[1] === parent
    )
      return parent.elements[0] === node ? "key" : "form";
    return "bare";
  };
  const add = (node: ts.Node, text: string, kind: Found["kind"]) =>
    found.push({ file, line: lineOf(node) + 1, text, client, kind });
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (cyrillic.test(node.text)) {
        const position = role(node);
        if (position === "key") add(node, node.text, "key");
        else if (position === "bare" && !ignored(node))
          add(node, node.text, mode === "keys" ? "key" : "bare");
      }
    } else if (ts.isTemplateExpression(node)) {
      const text =
        node.head.text + node.templateSpans.map((s) => s.literal.text).join("");
      if (cyrillic.test(text) && !ignored(node))
        add(node, node.getText(tree), "bare");
    } else if (ts.isJsxText(node)) {
      if (cyrillic.test(node.text) && !ignored(node))
        add(node, node.text.trim(), "bare");
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  const imports = tree.statements
    .filter(ts.isImportDeclaration)
    .map((s) => (s.moduleSpecifier as ts.StringLiteral).text);
  return { file, found, client, imports };
}

const scanned = Object.entries(areas).flatMap(([area, { mode, files }]) =>
  files.map((file) => ({ area, ...scan(file, mode) })),
);
const at = (f: Found) => `${f.file}:${f.line} ${JSON.stringify(f.text)}`;
const placeholders = (text: string) =>
  [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("i18n: адреса", () => {
  it("делит путь на язык и маршрут", () => {
    expect(splitLocale("/kk")).toEqual({ locale: "kk", path: "/" });
    expect(splitLocale("/kk/groups/x")).toEqual({
      locale: "kk",
      path: "/groups/x",
    });
    expect(splitLocale("/kkx")).toEqual({ locale: "ru", path: "/kkx" });
    expect(splitLocale("/groups")).toEqual({ locale: "ru", path: "/groups" });
  });
  it("строит ссылки на нужном языке", () => {
    expect(withLocale("/", "kk")).toBe("/kk");
    expect(withLocale("/?city=almaty", "kk")).toBe("/kk?city=almaty");
    expect(withLocale("/groups?city=almaty#top", "kk")).toBe(
      "/kk/groups?city=almaty#top",
    );
    expect(withLocale("/kk/groups", "kk")).toBe("/kk/groups");
    expect(withLocale("/groups", "ru")).toBe("/groups");
    for (const href of [
      "/api/auth/login",
      "/api",
      "/api?x=1",
      "/_next/x",
      "//evil.example",
      "https://wa.me/1",
      "#main",
      "mailto:a@b.kz",
    ])
      expect(withLocale(href, "kk")).toBe(href);
  });
  it("переключает язык той же страницы", () => {
    expect(switchLocale("/kk/groups?x=1", "ru")).toBe("/groups?x=1");
    expect(switchLocale("/kk", "ru")).toBe("/");
    expect(switchLocale("/", "kk")).toBe("/kk");
    expect(switchLocale("/groups/a#b", "kk")).toBe("/kk/groups/a#b");
    expect(switchLocale("/groups?x=1&y=?#top", "kk")).toBe(
      "/kk/groups?x=1&y=?#top",
    );
    expect(switchLocale("/kk?x=1#top", "ru")).toBe("/?x=1#top");
    // Аудит безопасности: путь вида //host не становится ссылкой на чужой сайт.
    expect(switchLocale("/kk//evil.example/x", "ru")).toBe("/");
    expect(switchLocale("/kk/\\evil.example", "ru")).toBe("/");
    expect(switchLocale("//evil.example", "kk")).toBe("/kk");
  });
  it("не возвращает после входа на страницу входа ни на одном языке", () => {
    expect(safeReturnPath("/kk/login")).toBeNull();
    expect(safeReturnPath("/kk/register?x=1")).toBeNull();
    expect(safeReturnPath("/kk/parent")).toBe("/kk/parent");
  });
  it("RETURN-01 в письмо о регистрации попадает только адрес группы или заявки", () => {
    for (const path of ["/groups/a-1", "/parent/apply/a-1", "/kk/groups/a-1"])
      expect(registrationReturnPath(path)).toBe(path);
    for (const bad of [
      undefined,
      null,
      7,
      "",
      "/admin",
      "/parent",
      "/groups",
      "/groups/a/apply",
      "/groups/a?x=1",
      "/groups/a#token=1",
      "/groups/../admin",
      "//evil.example/groups/a",
      "https://evil.example/groups/a",
      "/groups/a\n",
      "/groups/" + "a".repeat(121),
    ])
      expect(registrationReturnPath(bad)).toBeNull();
  });
});

// Правила /kk из next.config.ts — так, как их применяет Next
// (server/lib/router-utils/filesystem.js: buildCustomRoute; регистр не важен).
async function kkRoute(path: string) {
  const rewrites = await nextConfig.rewrites!();
  const rules = Array.isArray(rewrites) ? rewrites : rewrites.beforeFiles;
  for (const rule of rules ?? []) {
    const params = getPathMatch(rule.source, {
      strict: true,
      removeUnnamedParams: true,
      sensitive: false,
      regexModifier: (regex) => regex.replace(/\$$/, "(?:\\/)?$"),
    })(path);
    if (params)
      return prepareDestination({
        appendParamsToQuery: false,
        destination: rule.destination,
        params,
        query: {},
      }).parsedDestination.pathname;
  }
  return null;
}

describe("i18n: адреса /kk в next.config.ts", () => {
  it("ведут на обычные маршруты", async () => {
    expect(await kkRoute("/kk")).toBe("/");
    expect(await kkRoute("/kk/groups")).toBe("/groups");
    expect(await kkRoute("/kk/groups/demo-lesson-3/opengraph-image")).toBe(
      "/groups/demo-lesson-3/opengraph-image",
    );
    expect(await kkRoute("/kk/parent/apply/x")).toBe("/parent/apply/x");
    expect(await kkRoute("/kk/apis")).toBe("/apis");
  });
  it("не открывают под /kk API, файлы Next и двойной префикс", async () => {
    for (const path of [
      "/kk/api",
      "/kk/api/",
      "/kk/api/internal/mail",
      "/kk/API/internal/mail",
      "/kk/_next/static/x.js",
      "/kk/_next",
      "/kk/kk",
      "/kk/kk/groups",
      "/kkx",
      "/groups",
    ])
      expect(await kkRoute(path), path).toBeNull();
  });
});

describe("i18n: перевод", () => {
  const dictionary = {
    "Свободно {n} из {total}": "{total} орынның {n} бос",
    "{n} место": "{n} орын",
  };
  it("подставляет переменные и оставляет русский текст без перевода", () => {
    const { t } = makeI18n("kk", dictionary);
    expect(t("Свободно {n} из {total}", { n: 2, total: 8 })).toBe(
      "8 орынның 2 бос",
    );
    expect(t("Нет перевода {x}", { x: 1 })).toBe("Нет перевода 1");
    expect(
      makeI18n("ru", dictionary).t("Свободно {n} из {total}", {
        n: 2,
        total: 8,
      }),
    ).toBe("Свободно 2 из 8");
    expect(format("{a} {b}", { a: 1 })).toBe("1 {b}");
  });
  it("склоняет по-русски и не склоняет по-казахски", () => {
    const forms = ["{n} место", "{n} места", "{n} мест"] as const;
    expect([1, 2, 5, 11, 21, 112].map((n) => russianForm(n, forms))).toEqual([
      forms[0],
      forms[1],
      forms[2],
      forms[2],
      forms[0],
      forms[2],
    ]);
    expect(makeI18n("ru", dictionary).tn(3, forms)).toBe("3 места");
    expect(makeI18n("kk", dictionary).tn(3, forms)).toBe("3 орын");
    expect(makeI18n("kk", dictionary).tn(1000, forms, { n: "1 000" })).toBe(
      "1 000 орын",
    );
  });
});

describe("i18n: словарь", () => {
  const parts = { server: kk, client: kkClient };
  it("переводы не пустые и с теми же переменными", () => {
    const problems = Object.entries(parts).flatMap(([part, dictionary]) =>
      Object.entries(dictionary)
        .filter(
          ([key, value]) =>
            !value.trim() ||
            placeholders(key).join() !== placeholders(value).join() ||
            /^\s/.test(key) !== /^\s/.test(value) ||
            /\s$/.test(key) !== /\s$/.test(value),
        )
        .map(
          ([key, value]) =>
            `${part}: ${JSON.stringify(key)} → ${JSON.stringify(value)}`,
        ),
    );
    expect(problems).toEqual([]);
  });
  it("одна фраза переводится одинаково во всех частях словаря", () => {
    const all = {
      taxonomy,
      core,
      publicKk,
      publicClient,
      account,
      accountClient,
      content,
      api,
      teacher,
      teacherClient,
      seoKk,
      admin,
      adminApi,
      adminClient,
    };
    const seen = new Map<string, { part: string; value: string }>();
    const conflicts: string[] = [];
    for (const [part, dictionary] of Object.entries(all))
      for (const [key, value] of Object.entries(dictionary)) {
        const first = seen.get(key);
        if (first && first.value !== value)
          conflicts.push(
            `${JSON.stringify(key)}: ${first.part} → ${JSON.stringify(first.value)}, ${part} → ${JSON.stringify(value)}`,
          );
        else if (!first) seen.set(key, { part, value });
      }
    expect(conflicts).toEqual([]);
  });
  it("одна фраза переводится одинаково в серверном и клиентском словарях", () => {
    const conflicts = Object.entries(kkClient)
      .filter(([key, value]) => key in kk && kk[key] !== value)
      .map(([key]) => key);
    expect(conflicts).toEqual([]);
  });
  it("в словарях нет неиспользуемых фраз (кроме справочников из базы)", () => {
    const used = new Set(scanned.flatMap((s) => s.found.map((f) => f.text)));
    const unused = [...Object.keys(kk), ...Object.keys(kkClient)].filter(
      (key) => !used.has(key) && !(key in taxonomy),
    );
    expect(unused).toEqual([]);
  });
});

describe.each(Object.keys(areas))("i18n: раздел %s", (area) => {
  const files = scanned.filter((s) => s.area === area);
  it("весь русский текст проходит через перевод", () => {
    expect(
      files.flatMap((s) => s.found.filter((f) => f.kind === "bare")).map(at),
    ).toEqual([]);
  });
  it("у каждого ключа есть казахский перевод", () => {
    const missing = files
      .flatMap((s) => s.found.filter((f) => f.kind === "key"))
      .filter((f) => !(f.text in kkClient) && (f.client || !(f.text in kk)))
      .map((f) => (f.client ? `[клиентский словарь] ${at(f)}` : at(f)));
    expect(missing).toEqual([]);
  });
  it("клиентские компоненты не тянут в браузер серверный словарь", () => {
    const heavy = files
      .filter((s) => s.client)
      .flatMap((s) =>
        s.imports
          .filter((i) =>
            /^@\/i18n\/(locale|server|kk(\/(?!client$).*)?)$/.test(i),
          )
          .map((i) => `${s.file}: ${i}`),
      );
    expect(heavy).toEqual([]);
  });
});

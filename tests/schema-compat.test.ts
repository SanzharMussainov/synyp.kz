import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { classifyDatabase, redactConnectionStrings } from "@/lib/db-target";
import {
  describeSchemaReport,
  evaluateSchema,
  type MigrationRow,
} from "@/lib/schema-compat";
import { REQUIRED_MIGRATIONS } from "@/lib/schema-manifest";

const at = new Date("2026-11-07T00:00:00Z");
const applied = (name: string): MigrationRow => ({
  migration_name: name,
  finished_at: at,
  rolled_back_at: null,
});
const all = () => REQUIRED_MIGRATIONS.map(applied);
const last = REQUIRED_MIGRATIONS.at(-1)!;

describe("SCHEMA-MANIFEST", () => {
  it("совпадает с каталогом prisma/migrations (npm run db:manifest)", () => {
    const dir = "prisma/migrations";
    const names = readdirSync(dir)
      .filter(
        (name) =>
          statSync(path.join(dir, name)).isDirectory() &&
          existsSync(path.join(dir, name, "migration.sql")),
      )
      .sort();
    expect([...REQUIRED_MIGRATIONS]).toEqual(names);
  });
  it("упорядочен, без повторов, имена в формате Prisma", () => {
    expect([...REQUIRED_MIGRATIONS]).toEqual([...REQUIRED_MIGRATIONS].sort());
    expect(new Set(REQUIRED_MIGRATIONS).size).toBe(REQUIRED_MIGRATIONS.length);
    for (const name of REQUIRED_MIGRATIONS)
      expect(name).toMatch(/^\d{12}_[a-z0-9_]+$/);
  });
});

describe("SCHEMA-COMPAT", () => {
  it("совместима, когда все обязательные миграции завершены", () => {
    expect(evaluateSchema(all())).toEqual({
      compatible: true,
      missing: [],
      failed: [],
      unexpected: [],
    });
  });
  it("код с текущим набором миграций против БД с 10: недостающие перечислены", () => {
    const report = evaluateSchema(all().slice(0, 10));
    expect(report.compatible).toBe(false);
    expect(report.missing).toEqual(REQUIRED_MIGRATIONS.slice(10));
  });
  it("то же количество, но другие идентификаторы — несовместима", () => {
    const rows = all();
    rows[rows.length - 1] = applied("209912310001_foreign");
    expect(rows).toHaveLength(REQUIRED_MIGRATIONS.length);
    expect(evaluateSchema(rows)).toEqual({
      compatible: false,
      missing: [last],
      failed: [],
      unexpected: ["209912310001_foreign"],
    });
  });
  it("незавершённая миграция без отката блокирует", () => {
    const rows = all();
    rows[rows.length - 1] = {
      migration_name: last,
      finished_at: null,
      rolled_back_at: null,
    };
    expect(evaluateSchema(rows)).toMatchObject({
      compatible: false,
      missing: [last],
      failed: [last],
    });
  });
  it("откат без повторного применения считается отсутствием", () => {
    const rows = all();
    rows[rows.length - 1] = {
      migration_name: last,
      finished_at: null,
      rolled_back_at: at,
    };
    expect(evaluateSchema(rows)).toEqual({
      compatible: false,
      missing: [last],
      failed: [],
      unexpected: [],
    });
  });
  it("откат и повторное применение — совместима", () => {
    const rows = [
      { migration_name: last, finished_at: null, rolled_back_at: at },
      ...all(),
    ];
    expect(evaluateSchema(rows).compatible).toBe(true);
  });
  it("БД новее кода — несовместима", () => {
    const report = evaluateSchema([
      ...all(),
      applied("209912310001_newer_than_code"),
    ]);
    expect(report).toEqual({
      compatible: false,
      missing: [],
      failed: [],
      unexpected: ["209912310001_newer_than_code"],
    });
  });
  it("незавершённая неизвестная миграция тоже блокирует", () => {
    const report = evaluateSchema([
      ...all(),
      {
        migration_name: "209912310001_half",
        finished_at: null,
        rolled_back_at: null,
      },
    ]);
    expect(report.compatible).toBe(false);
    expect(report.failed).toEqual(["209912310001_half"]);
  });
  it("пустая БД — нет ни одной обязательной миграции", () => {
    expect(evaluateSchema([]).missing).toEqual([...REQUIRED_MIGRATIONS]);
  });
  it("сводка содержит только имена миграций", () => {
    const text = describeSchemaReport(evaluateSchema(all().slice(0, -1)));
    expect(text).toBe(`не применены: ${last}`);
    expect(describeSchemaReport(evaluateSchema(all()))).toBe(
      "схема совместима",
    );
  });
});

describe("DB-TARGET", () => {
  it("классифицирует адреса и не показывает пароль", () => {
    expect(
      classifyDatabase(
        "postgresql://synyp_runtime:secret-value@127.0.0.1:5434/synyp_test",
      ),
    ).toEqual({
      kind: "isolated-test",
      label: "synyp_runtime@127.0.0.1:5434/synyp_test",
      database: "synyp_test",
      loopbackTest: true,
    });
    const main = classifyDatabase(
      "postgresql://synyp_runtime:secret-value@127.0.0.1:5433/toptap_dev",
    );
    expect(main.kind).toBe("main-local");
    expect(main.label).not.toContain("secret-value");
    expect(
      classifyDatabase("postgresql://u:p@test-db:5432/synyp_test"),
    ).toMatchObject({ kind: "isolated-test", loopbackTest: false });
    expect(classifyDatabase("postgresql://u:p@db:5432/synyp").kind).toBe(
      "other",
    );
    expect(classifyDatabase(undefined).kind).toBe("invalid");
    expect(classifyDatabase("https://example.test/x").kind).toBe("invalid");
  });
  it("скрывает пароль в тексте ошибки", () => {
    expect(
      redactConnectionStrings(
        "connect postgresql://synyp_migrator:s3cr3t@127.0.0.1:5433/toptap_dev failed",
      ),
    ).toBe(
      "connect postgresql://synyp_migrator:***@127.0.0.1:5433/toptap_dev failed",
    );
  });
});

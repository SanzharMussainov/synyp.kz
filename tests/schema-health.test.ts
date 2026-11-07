import pg from "pg";
import { expect, it, vi } from "vitest";
import {
  MIGRATION_STATUS_SQL,
  evaluateSchema,
  type MigrationRow,
} from "@/lib/schema-compat";
import { REQUIRED_MIGRATIONS } from "@/lib/schema-manifest";

const runtime = new URL(process.env.DATABASE_URL!);
const fixture = new URL(process.env.FIXTURE_DATABASE_URL || "about:blank");
if (
  process.env.RUN_DB_TESTS !== "1" ||
  runtime.username !== "synyp_runtime" ||
  runtime.hostname !== "127.0.0.1" ||
  runtime.port !== "5434" ||
  runtime.pathname !== "/synyp_test" ||
  fixture.pathname !== "/synyp_test" ||
  fixture.port !== "5434"
)
  throw Error("Expected isolated runtime");

async function withClient<T>(url: URL, run: (c: pg.Client) => Promise<T>) {
  const c = new pg.Client({ connectionString: url.href });
  await c.connect();
  try {
    return await run(c);
  } finally {
    await c.end();
  }
}
const statusRows = (c: pg.Client) =>
  c.query<MigrationRow>(MIGRATION_STATUS_SQL).then((r) => r.rows);

it("SCHEMA-DB: synyp_runtime читает состояние миграций, тестовая БД совместима", async () => {
  const rows = await withClient(runtime, statusRows);
  expect(evaluateSchema(rows)).toEqual({
    compatible: true,
    missing: [],
    failed: [],
    unexpected: [],
  });
  expect(rows.map((r) => r.migration_name).sort()).toEqual([
    ...REQUIRED_MIGRATIONS,
  ]);
});

it("SCHEMA-GRANT: runtime видит только имя и состояние миграций и ничего не меняет", async () => {
  await withClient(runtime, async (c) => {
    for (const sql of [
      'SELECT "logs" FROM "_prisma_migrations"',
      'SELECT "checksum" FROM "_prisma_migrations"',
      'SELECT * FROM "_prisma_migrations"',
      'UPDATE "_prisma_migrations" SET "finished_at"=now() WHERE false',
      'DELETE FROM "_prisma_migrations" WHERE false',
      'INSERT INTO "_prisma_migrations"("id","checksum","migration_name") VALUES (\'qa\',\'qa\',\'qa\')',
      'TRUNCATE "_prisma_migrations"',
    ])
      await expect(c.query(sql)).rejects.toMatchObject({ code: "42501" });
  });
});

it("SCHEMA-STATE: откат и незавершённая миграция в БД обнаруживаются (изменения откатываются)", async () => {
  await withClient(fixture, async (c) => {
    await c.query("BEGIN");
    try {
      await c.query(
        'UPDATE "_prisma_migrations" SET "rolled_back_at"=now() WHERE "migration_name"=$1',
        [REQUIRED_MIGRATIONS.at(-1)],
      );
      await c.query(
        `INSERT INTO "_prisma_migrations"("id","checksum","migration_name","started_at") VALUES (gen_random_uuid()::text, repeat('0',64), '209912310001_qa_unfinished', now())`,
      );
      expect(evaluateSchema(await statusRows(c))).toEqual({
        compatible: false,
        missing: [REQUIRED_MIGRATIONS.at(-1)],
        failed: ["209912310001_qa_unfinished"],
        unexpected: [],
      });
    } finally {
      await c.query("ROLLBACK");
    }
  });
  expect(evaluateSchema(await withClient(runtime, statusRows)).compatible).toBe(
    true,
  );
});

it("HEALTH: совместимая схема — 200 и ready=true", async () => {
  const { GET } = await import("@/app/api/health/route");
  const res = await GET();
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(await res.json()).toEqual({ ready: true });
});

it("HEALTH: недостающая миграция — 503 без подробностей для клиента", async () => {
  vi.resetModules();
  vi.doMock("@/lib/schema-manifest", () => ({
    REQUIRED_MIGRATIONS: [...REQUIRED_MIGRATIONS, "209912310001_qa_future"],
  }));
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    const { GET } = await import("@/app/api/health/route");
    const res = await GET();
    expect(res.status).toBe(503);
    const body = await res.text();
    expect(JSON.parse(body)).toEqual({ ready: false });
    expect(body).not.toMatch(/2099|_prisma|SELECT|migration/i);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("209912310001_qa_future"),
    );
  } finally {
    log.mockRestore();
    vi.doUnmock("@/lib/schema-manifest");
    vi.resetModules();
  }
});

it("HEALTH: ошибка БД — 503 без текста ошибки и SQL", async () => {
  vi.resetModules();
  vi.doMock("@/lib/db", () => ({
    db: {
      $queryRaw: async () => [{ key: "default" }],
      $queryRawUnsafe: async () => {
        throw Object.assign(
          new Error('permission denied for table "_prisma_migrations"'),
          { code: "P2010" },
        );
      },
    },
  }));
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    const { GET } = await import("@/app/api/health/route");
    const res = await GET();
    expect(res.status).toBe(503);
    const body = await res.text();
    expect(JSON.parse(body)).toEqual({ ready: false });
    expect(body).not.toMatch(/permission|_prisma|P2010/i);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("P2010"));
    expect(log).not.toHaveBeenCalledWith(
      expect.stringContaining("permission denied"),
    );
  } finally {
    log.mockRestore();
    vi.doUnmock("@/lib/db");
    vi.resetModules();
  }
});

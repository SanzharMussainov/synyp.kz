import pg from "pg";
import { expect, it } from "vitest";
const url = new URL(process.env.DATABASE_URL!);
if (
  process.env.RUN_DB_TESTS !== "1" ||
  url.username !== "synyp_runtime" ||
  url.hostname !== "127.0.0.1" ||
  url.port !== "5434" ||
  url.pathname !== "/synyp_test"
)
  throw Error("Expected isolated runtime");
it("PG-RUNTIME: отсутствуют опасные атрибуты, членство, владение и CREATE", async () => {
  const c = new pg.Client({ connectionString: url.href });
  await c.connect();
  try {
    const r = await c.query(
      `SELECT current_user AS role,rolsuper,rolcreatedb,rolcreaterole,rolbypassrls,rolreplication,rolinherit,has_database_privilege(current_database(),'CREATE') AS ddl,has_database_privilege(current_database(),'TEMP') AS temp,has_schema_privilege('public','CREATE') AS create_schema FROM pg_roles WHERE rolname=current_user`,
    );
    expect(r.rows[0]).toEqual({
      role: "synyp_runtime",
      rolsuper: false,
      rolcreatedb: false,
      rolcreaterole: false,
      rolbypassrls: false,
      rolreplication: false,
      rolinherit: false,
      ddl: false,
      temp: false,
      create_schema: false,
    });
    expect(
      (
        await c.query(
          "SELECT 1 FROM pg_auth_members WHERE member=current_user::regrole",
        )
      ).rowCount,
    ).toBe(0);
    const tables = await c.query(
      `SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' AND (relname LIKE 'Finance%' OR relname LIKE 'Tuition%') AND (relowner<>'synyp_owner'::regrole OR has_table_privilege(oid,'UPDATE') OR has_table_privilege(oid,'DELETE') OR has_table_privilege(oid,'TRUNCATE') OR has_table_privilege(oid,'TRIGGER'))`,
    );
    expect(tables.rows).toEqual([]);
  } finally {
    await c.end();
  }
});
it("PG-DENY: реальные команды изменения финансовой истории, DDL и SET ROLE дают 42501", async () => {
  const c = new pg.Client({ connectionString: url.href });
  await c.connect();
  try {
    for (const sql of [
      'UPDATE "FinanceStatement" SET "amountTiyn"=0 WHERE false',
      'DELETE FROM "FinanceLine" WHERE false',
      'TRUNCATE "FinanceLine" CASCADE',
      "CREATE TABLE public.qa_denied(id int)",
      'ALTER TABLE "FinanceStatement" DISABLE TRIGGER ALL',
      'DROP TRIGGER finance_immutable ON "FinanceStatement"',
      "SET ROLE synyp_owner",
      "SET ROLE synyp_migrator",
      "SET ROLE synyp_test",
    ]) {
      await c.query("BEGIN");
      try {
        await expect(c.query(sql)).rejects.toMatchObject({ code: "42501" });
      } finally {
        await c.query("ROLLBACK");
      }
    }
  } finally {
    await c.end();
  }
});

it("PG-CONNECT: пул отклоняет привилегированную роль до передачи соединения Prisma", async () => {
  const { requireRuntimeRole } = await import("../src/lib/runtime-role");
  const fixture = new URL(process.env.FIXTURE_DATABASE_URL!);
  if (
    fixture.host !== url.host ||
    fixture.pathname !== url.pathname ||
    fixture.username !== "synyp_test"
  )
    throw Error("only isolated fixture");
  const c = new pg.Client({ connectionString: fixture.href });
  await c.connect();
  try {
    await expect(requireRuntimeRole(c)).rejects.toThrow(
      "Недопустимые полномочия",
    );
  } finally {
    await c.end();
  }
});

// Inspect the same DATABASE_URL as the local app. Never print its credentials.
import pg from "pg";
const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  options: "-c default_transaction_read_only=on -c statement_timeout=5000",
  connectionTimeoutMillis: 4000,
});
try {
  if (!process.env.DATABASE_URL) throw new Error("missing configuration");
  await client.connect();
  await client.query("BEGIN READ ONLY");
  const role =
    await client.query(`SELECT current_user AS role, current_database() AS database,
    rolsuper AS superuser, rolcreaterole AS create_role, rolcreatedb AS create_database,
    has_schema_privilege(current_user,'public','CREATE') AS create_in_public
    FROM pg_roles WHERE rolname=current_user`);
  console.table(role.rows);
  const rights = await client.query(`SELECT c.relname AS relation,
    has_table_privilege(c.oid,'UPDATE') AS update,
    has_table_privilege(c.oid,'DELETE') AS delete,
    has_table_privilege(c.oid,'TRUNCATE') AS truncate,
    has_table_privilege(c.oid,'TRIGGER') AS create_trigger,
    pg_has_role(c.relowner,'USAGE') AS effective_owner
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind='r' AND
      (c.relname LIKE 'Finance%' OR c.relname LIKE 'Tuition%' OR c.relname='User')
    ORDER BY c.relname`);
  console.table(rights.rows);
  await client.query("ROLLBACK");
} catch (error) {
  console.error(
    "Role inspection unavailable:",
    error.code || "connection/configuration error",
  );
  process.exitCode = 1;
} finally {
  await client.end();
}

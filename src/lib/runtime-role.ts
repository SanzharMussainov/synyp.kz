import type { ClientBase } from "pg";
// pg-pool awaits this hook before handing each new physical connection to Prisma.
export async function requireRuntimeRole(client: ClientBase) {
  const result =
    await client.query(`SELECT session_user='synyp_runtime' AND current_user=session_user
 AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls OR rolreplication OR rolinherit)
 AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=r.oid)
 AND NOT has_database_privilege(current_database(),'CREATE')
 AND NOT has_schema_privilege('public','CREATE')
 AND NOT EXISTS (SELECT FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relowner=r.oid)
 AND NOT EXISTS (SELECT FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND
 (has_table_privilege(c.oid,'TRUNCATE') OR has_table_privilege(c.oid,'TRIGGER') OR
 ((c.relname LIKE 'Finance%' OR c.relname LIKE 'Tuition%') AND (has_table_privilege(c.oid,'UPDATE') OR has_table_privilege(c.oid,'DELETE')))))
 AS safe FROM pg_roles r WHERE rolname=current_user`);
  if (!result.rows[0]?.safe)
    throw Error(
      "Недопустимые полномочия PostgreSQL. Требуется ограниченная роль приложения.",
    );
}

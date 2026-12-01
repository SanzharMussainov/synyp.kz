-- Run by the DBA of an existing Synyp database: the login role of the trusted
-- administrative tool (scripts/finance-admin.ts). Pure SQL, idempotent, sets NO password.
--
-- Afterwards:
--  1. set the password interactively (psql: \password synyp_finance_admin) and keep it only
--     where the trusted tool runs: .env.finance-admin.local on a local machine, or
--     /etc/synyp/finance-admin.env read by the finance-admin service on the server; never
--     .env.local or the application's environment (scripts/preflight-runtime.ts refuses
--     to start otherwise);
--  2. as synyp_migrator apply ops/postgres/runtime-grants.sql and then
--     ops/postgres/finance-admin-grants.sql.
-- The role inherits nothing and belongs to no other role: everything it can do comes
-- from finance-admin-grants.sql.
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'synyp_finance_admin') THEN
  CREATE ROLE synyp_finance_admin LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
 ELSE
  ALTER ROLE synyp_finance_admin LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
 END IF;
 IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member
             WHERE r.rolname = 'synyp_finance_admin') THEN
  RAISE EXCEPTION 'synyp_finance_admin must not be a member of other roles';
 END IF;
 EXECUTE format('GRANT CONNECT ON DATABASE %I TO synyp_finance_admin', current_database());
END $$;

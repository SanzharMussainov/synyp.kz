-- psql -1 (one transaction) as the DBA in the dedicated database, AFTER the migrations; idempotent:
-- run it again after every migration, like runtime-grants.sql. Provision the password
-- separately (ALTER ROLE synyp_backup PASSWORD ... or \password).
--
-- synyp_backup reads every table pg_dump needs, including the schemas synyp_admin
-- (administrator factors, review requests, the launch promotion) and synyp_crypto;
-- without them pg_dump stops with "permission denied". It writes nothing and executes
-- no function: USAGE on a schema does not grant EXECUTE, and the functions there are
-- revoked from PUBLIC. synyp_admin.batch_grant is read too, because pg_dump locks every
-- table it describes; that table is empty outside a running confirmation transaction
-- (migration 202611130005 inserts and deletes its row in the same transaction), and
-- ops/backup/create.sh excludes its data from the dump anyway.
\set ON_ERROR_STOP on
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'synyp_backup') THEN
  CREATE ROLE synyp_backup LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
 ELSE
  ALTER ROLE synyp_backup LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
 END IF;
 IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member
             WHERE r.rolname = 'synyp_backup') THEN
  RAISE EXCEPTION 'synyp_backup must not be a member of other roles';
 END IF;
 EXECUTE format('GRANT CONNECT ON DATABASE %I TO synyp_backup', current_database());
END $$;
GRANT USAGE ON SCHEMA public TO synyp_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO synyp_backup;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO synyp_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE synyp_owner IN SCHEMA public GRANT SELECT ON TABLES TO synyp_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE synyp_owner IN SCHEMA public GRANT SELECT ON SEQUENCES TO synyp_backup;
DO $$
DECLARE s text;
BEGIN
 FOREACH s IN ARRAY ARRAY['synyp_admin', 'synyp_crypto'] LOOP
  IF to_regnamespace(s) IS NOT NULL THEN
   EXECUTE format('GRANT USAGE ON SCHEMA %I TO synyp_backup', s);
   EXECUTE format('GRANT SELECT ON ALL TABLES IN SCHEMA %I TO synyp_backup', s);
   EXECUTE format('GRANT SELECT ON ALL SEQUENCES IN SCHEMA %I TO synyp_backup', s);
   EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE synyp_owner IN SCHEMA %I GRANT SELECT ON TABLES TO synyp_backup', s);
  END IF;
 END LOOP;
END $$;

-- Run by the DBA (superuser) of an EXISTING Synyp database before applying migration
-- 202611090002 and later, e.g. toptap_dev at 10 migrations. Pure SQL, idempotent.
--
-- Migration 202611090002 creates the schemas synyp_admin and synyp_crypto and the
-- trusted extension pgcrypto (HMAC for TOTP) as synyp_owner. In a database created by
-- the DBA (not by ops/postgres/new-database-roles.sql on a dedicated cluster) the owner
-- role has no CREATE privilege on the database, and the migration stops.
--
-- Applying this to toptap_dev means pgcrypto in the main database: owner decision
-- required (docs/MAIN_DB_MIGRATION_RUNBOOK.md). The rehearsal applies it to a copy only.
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'synyp_owner') THEN
  RAISE EXCEPTION 'Role synyp_owner is missing: the database has not been moved to Synyp roles';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pgcrypto') THEN
  RAISE EXCEPTION 'pgcrypto is not available in this PostgreSQL build';
 END IF;
 EXECUTE format('GRANT CREATE ON DATABASE %I TO synyp_owner', current_database());
END $$;

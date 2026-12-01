-- psql only. For a NEW dedicated database/cluster; existing installations
-- require an ownership inventory, backup and a separately approved cutover.
-- Order on a new database (docs/DEPLOY_PRODUCTION.md, section 7): this file and
-- finance-admin-role.sql as the DBA; role passwords; the migrations as synyp_migrator;
-- runtime-grants.sql and finance-admin-grants.sql as synyp_migrator; backup-reader.sql
-- as the DBA (after the migrations). scripts/rehearse-production-db.mjs runs the whole
-- order on a throwaway container.
\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE synyp_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE synyp_migrator LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE synyp_runtime LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT synyp_owner TO synyp_migrator;
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database()) \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO synyp_migrator,synyp_runtime', current_database()) \gexec
-- Migration 202611090002 creates the schemas synyp_admin and synyp_crypto and the
-- trusted extension pgcrypto as synyp_owner: that needs CREATE on the database (the
-- same grant ops/postgres/main-db-prerequisites.sql gives an existing database).
SELECT format('GRANT CREATE ON DATABASE %I TO synyp_owner', current_database()) \gexec
SELECT format('ALTER ROLE synyp_migrator IN DATABASE %I SET role TO synyp_owner', current_database()) \gexec
ALTER SCHEMA public OWNER TO synyp_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
COMMIT;
-- Set login passwords via a secret manager or interactive \password.

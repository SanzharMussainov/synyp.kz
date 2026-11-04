-- psql only. For a NEW dedicated database/cluster; existing installations
-- require an ownership inventory, backup and a separately approved cutover.
\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE synyp_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE synyp_migrator LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE synyp_runtime LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT synyp_owner TO synyp_migrator;
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database()) \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO synyp_migrator,synyp_runtime', current_database()) \gexec
SELECT format('ALTER ROLE synyp_migrator IN DATABASE %I SET role TO synyp_owner', current_database()) \gexec
ALTER SCHEMA public OWNER TO synyp_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
COMMIT;
-- Set login passwords via a secret manager or interactive \password.


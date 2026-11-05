-- DBA in the intended dedicated database; provision password separately.
CREATE ROLE synyp_backup LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
SELECT format('GRANT CONNECT ON DATABASE %I TO synyp_backup',current_database()) \gexec
GRANT USAGE ON SCHEMA public TO synyp_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO synyp_backup;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO synyp_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE synyp_owner IN SCHEMA public GRANT SELECT ON TABLES TO synyp_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE synyp_owner IN SCHEMA public GRANT SELECT ON SEQUENCES TO synyp_backup;


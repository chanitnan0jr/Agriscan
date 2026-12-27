-- Run once as the cluster administrator before the first CI deployment.
\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE agriscan_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE agriscan_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE agriscan_backup LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO agriscan_migrator;
GRANT USAGE ON SCHEMA public TO agriscan_app, agriscan_backup;
-- Transfer only the tables of an existing AgriScan database, including owned sequences.
ALTER TABLE IF EXISTS public.goose_db_version OWNER TO agriscan_migrator;
ALTER TABLE IF EXISTS public.users OWNER TO agriscan_migrator;
ALTER TABLE IF EXISTS public.user_auth_providers OWNER TO agriscan_migrator;
ALTER TABLE IF EXISTS public.user_sessions OWNER TO agriscan_migrator;
ALTER TABLE IF EXISTS public.password_resets OWNER TO agriscan_migrator;
ALTER TABLE IF EXISTS public.samples OWNER TO agriscan_migrator;
ALTER TABLE IF EXISTS public.mycotoxin_results OWNER TO agriscan_migrator;
ALTER TABLE IF EXISTS public.sample_process_logs OWNER TO agriscan_migrator;
ALTER TABLE IF EXISTS public.import_jobs OWNER TO agriscan_migrator;
ALTER TABLE IF EXISTS public.external_weather_cache OWNER TO agriscan_migrator;
ALTER TABLE IF EXISTS public.audit_logs OWNER TO agriscan_migrator;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO agriscan_backup;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO agriscan_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE agriscan_migrator IN SCHEMA public GRANT SELECT ON TABLES TO agriscan_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE agriscan_migrator IN SCHEMA public GRANT SELECT ON SEQUENCES TO agriscan_backup;
COMMIT;

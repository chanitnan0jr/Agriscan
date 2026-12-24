\set ON_ERROR_STOP on
BEGIN;
-- Account management: administrators create, edit and delete users; id and created_at never change.
GRANT SELECT, INSERT, DELETE ON users TO agriscan_app;
GRANT UPDATE (email, name, password_hash, role, token_version, is_active, temporary_password_expires_at, updated_at) ON users TO agriscan_app;
GRANT SELECT, INSERT, UPDATE ON user_auth_providers, samples, mycotoxin_results, external_weather_cache TO agriscan_app;
GRANT DELETE ON user_auth_providers, samples TO agriscan_app;
GRANT SELECT, INSERT ON sample_process_logs TO agriscan_app;
GRANT INSERT ON audit_logs TO agriscan_app;
-- "Was this account ever used" (user list and deletion) reads who acted, and nothing else of the log.
GRANT SELECT (actor_id) ON audit_logs TO agriscan_app;
GRANT USAGE ON SEQUENCE users_id_seq, user_auth_providers_id_seq, samples_id_seq, mycotoxin_results_id_seq,
    sample_process_logs_id_seq,
    external_weather_cache_id_seq, audit_logs_id_seq TO agriscan_app;
COMMIT;

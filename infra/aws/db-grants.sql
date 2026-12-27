\set ON_ERROR_STOP on
BEGIN;
-- Account management: administrators create, edit and delete users; id and created_at never change.
GRANT SELECT, INSERT, DELETE ON users TO agriscan_app;
GRANT UPDATE (email, name, password_hash, role, token_version, is_active, temporary_password_expires_at, updated_at) ON users TO agriscan_app;
-- A session row is added at sign-in, moved by a refresh and removed at sign-out.
GRANT SELECT, INSERT, DELETE ON user_sessions TO agriscan_app;
GRANT UPDATE (expires_at) ON user_sessions TO agriscan_app;
-- The newest reset link of an account replaces the one before it, and using it removes it.
GRANT SELECT, INSERT, UPDATE, DELETE ON password_resets TO agriscan_app;
GRANT SELECT, INSERT, UPDATE ON user_auth_providers, samples, mycotoxin_results, external_weather_cache TO agriscan_app;
GRANT DELETE ON user_auth_providers, samples, mycotoxin_results TO agriscan_app;
-- Taking back the latest approved step removes that one row; earlier steps stay.
GRANT SELECT, INSERT, DELETE ON sample_process_logs TO agriscan_app;
-- Import jobs are the history of imported files: the worker updates them and nothing removes them.
GRANT SELECT, INSERT, UPDATE ON import_jobs TO agriscan_app;
-- The activity log page reads every column; rows are never changed or removed by the application.
GRANT SELECT, INSERT ON audit_logs TO agriscan_app;
GRANT USAGE ON SEQUENCE users_id_seq, user_auth_providers_id_seq, samples_id_seq, mycotoxin_results_id_seq,
    sample_process_logs_id_seq,
    external_weather_cache_id_seq, audit_logs_id_seq, import_jobs_id_seq, user_sessions_id_seq TO agriscan_app;
COMMIT;

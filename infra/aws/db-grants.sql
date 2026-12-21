\set ON_ERROR_STOP on
BEGIN;
GRANT SELECT, UPDATE (token_version, updated_at) ON users TO agriscan_app;
GRANT SELECT, INSERT, UPDATE ON user_auth_providers, samples, mycotoxin_results, external_weather_cache TO agriscan_app;
GRANT DELETE ON samples TO agriscan_app;
GRANT SELECT, INSERT ON sample_process_logs TO agriscan_app;
GRANT INSERT ON audit_logs TO agriscan_app;
GRANT USAGE ON SEQUENCE user_auth_providers_id_seq, samples_id_seq, mycotoxin_results_id_seq,
    sample_process_logs_id_seq,
    external_weather_cache_id_seq, audit_logs_id_seq TO agriscan_app;
COMMIT;

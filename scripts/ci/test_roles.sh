#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../infra/aws"
# This runs after the restore drill against its independent copy of the schema.
[[ ${GITHUB_ACTIONS:-} == true && "$DATABASE_URL" == 'postgres://agriscan:agriscan@127.0.0.1:5436/agriscan?sslmode=disable' ]]
target="${DATABASE_URL%/*}/restore_check?sslmode=disable"
psql "$target" -X -v ON_ERROR_STOP=1 <<'SQL'
\i db-roles.sql
SET ROLE agriscan_migrator;
\i db-grants.sql
SET ROLE agriscan_app;
BEGIN;
SELECT id FROM users FOR UPDATE;
UPDATE users SET token_version = token_version + 1;
INSERT INTO users (email, name, role, password_hash, temporary_password_expires_at) VALUES ('ci-perms@example.test', 'CI Perms', 'researcher', 'x', NOW());
UPDATE users SET name = 'CI Renamed', role = 'administrator', is_active = FALSE, email = 'ci-perms2@example.test', password_hash = NULL, temporary_password_expires_at = NULL, updated_at = NOW() WHERE email = 'ci-perms@example.test';
INSERT INTO user_auth_providers (user_id, provider, provider_user_id) SELECT id, 'google', 'ci-perms' FROM users WHERE email = 'ci-perms2@example.test';
DELETE FROM user_auth_providers WHERE provider_user_id = 'ci-perms';
-- Signing in, refreshing and signing out; the last session goes with its account below.
INSERT INTO user_sessions (user_id, expires_at) SELECT id, NOW() FROM users WHERE email = 'ci-perms2@example.test';
UPDATE user_sessions SET expires_at = NOW() + INTERVAL '7 days' WHERE id = (SELECT MAX(id) FROM user_sessions) RETURNING user_id;
WITH ended AS (DELETE FROM user_sessions WHERE user_id = (SELECT id FROM users WHERE email = 'ci-perms2@example.test'))
INSERT INTO user_sessions (user_id, expires_at) SELECT id, NOW() FROM users WHERE email = 'ci-perms2@example.test' RETURNING id;
-- A link for a new password: stored, replaced by a newer one, looked up, and used up with every session of the account.
INSERT INTO password_resets AS r (user_id, token_hash, token_version, expires_at)
SELECT id, 'ci', token_version, NOW() + INTERVAL '30 minutes' FROM users WHERE email = 'ci-perms2@example.test'
ON CONFLICT (user_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, token_version = EXCLUDED.token_version, expires_at = EXCLUDED.expires_at, requested_at = NOW()
WHERE r.requested_at <= NOW() RETURNING user_id;
UPDATE users u SET password_hash = 'y', temporary_password_expires_at = NULL, token_version = u.token_version + 1, updated_at = NOW()
FROM password_resets r WHERE r.token_hash = 'ci' AND r.expires_at > NOW() AND r.user_id = u.id AND r.token_version = u.token_version RETURNING u.id;
WITH link AS (DELETE FROM password_resets WHERE user_id = (SELECT id FROM users WHERE email = 'ci-perms2@example.test'))
DELETE FROM user_sessions WHERE user_id = (SELECT id FROM users WHERE email = 'ci-perms2@example.test');
INSERT INTO audit_logs (actor_id, action, resource_type, resource_id) SELECT id, 'user.create', 'user', id::text FROM users WHERE email = 'ci-perms2@example.test';
-- The activity log reads every column, and a refused sign-in is written with a relaxed commit in the same statement.
SELECT id, created_at, actor_id, action, resource_type, resource_id, metadata FROM audit_logs ORDER BY id DESC LIMIT 1;
WITH relaxed AS (SELECT set_config('synchronous_commit', 'off', true))
INSERT INTO audit_logs (actor_id, action, resource_type, resource_id, metadata)
SELECT NULL, 'auth.sign_in_failed', 'user', u.id::text, '{}'::jsonb FROM relaxed, users u
WHERE u.email = 'ci-perms2@example.test' ON CONFLICT DO NOTHING;
-- The import worker locks, claims, advances and ends a job.
INSERT INTO import_jobs (user_id, filename, file_sha256, mode, file_data, total_rows)
SELECT id, 'ci.csv', repeat('0', 64), 'update', 'x', 1 FROM users WHERE email = 'ci-perms2@example.test';
SELECT pg_try_advisory_lock('import_jobs'::regclass::oid::bigint), pg_advisory_unlock('import_jobs'::regclass::oid::bigint);
UPDATE import_jobs SET status = 'processing', started_at = NOW() WHERE status = 'queued' RETURNING file_data;
UPDATE import_jobs SET status = 'completed', processed_rows = 1, report = 'x', finished_at = NOW(), file_data = NULL WHERE status = 'processing';
-- The "never used" check of the user list and of user deletion reads who acted in the audit log.
SELECT u.id FROM users u WHERE NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.actor_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM samples s WHERE s.recorded_by_id = u.id OR s.updated_by_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM import_jobs j WHERE j.user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM user_sessions e WHERE e.user_id = u.id)
  AND NOT EXISTS (SELECT 1 FROM sample_process_logs l WHERE l.conducted_by_id = u.id);
DELETE FROM users WHERE email = 'ci-perms2@example.test';
INSERT INTO samples (sample_id, sub_type, region, province) VALUES ('CI-PERMS', 'rice', 'Central', 'Bangkok');
INSERT INTO mycotoxin_results (sample_id, toxin_code, value) SELECT id, 'AFB1', 1 FROM samples WHERE sample_id = 'CI-PERMS';
INSERT INTO sample_process_logs (sample_id, state) SELECT id, 'registered' FROM samples WHERE sample_id = 'CI-PERMS';
INSERT INTO sample_process_logs (sample_id, state) SELECT id, 'preparing' FROM samples WHERE sample_id = 'CI-PERMS';
SELECT state, performed_by FROM sample_process_logs LIMIT 1;
-- Taking back the latest approved step removes that one row.
DELETE FROM sample_process_logs WHERE state = 'preparing' AND sample_id = (SELECT id FROM samples WHERE sample_id = 'CI-PERMS');
-- Editing a sample can remove one result, and reads what it removed for the activity log.
DELETE FROM mycotoxin_results WHERE toxin_code = 'AFB1' AND sample_id = (SELECT id FROM samples WHERE sample_id = 'CI-PERMS') RETURNING *;
DELETE FROM samples WHERE sample_id = 'CI-PERMS';
ROLLBACK;
RESET ROLE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('agriscan_app','agriscan_backup','agriscan_migrator')
             AND (rolsuper OR rolcreatedb OR rolcreaterole))
     OR has_schema_privilege('agriscan_app','public','CREATE')
     OR has_table_privilege('agriscan_app','goose_db_version','UPDATE')
     OR has_column_privilege('agriscan_app','users','id','UPDATE')
     OR has_column_privilege('agriscan_app','users','created_at','UPDATE')
     OR NOT has_table_privilege('agriscan_app','audit_logs','SELECT')
     OR has_table_privilege('agriscan_app','audit_logs','UPDATE')
     OR has_table_privilege('agriscan_app','audit_logs','DELETE')
     OR has_table_privilege('agriscan_app','audit_logs','TRUNCATE')
     OR has_table_privilege('agriscan_app','import_jobs','DELETE')
     OR NOT has_table_privilege('agriscan_app','sample_process_logs','DELETE')
     OR has_column_privilege('agriscan_app','user_sessions','user_id','UPDATE')
     OR has_table_privilege('agriscan_backup','samples','INSERT')
     OR NOT has_table_privilege('agriscan_backup','samples','SELECT') THEN
    RAISE EXCEPTION 'Unexpected role privileges';
  END IF;
END $$;
SQL
pg_dump --role=agriscan_backup -Fc --no-owner "$target" >/dev/null

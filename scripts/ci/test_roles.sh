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
INSERT INTO samples (sample_id, sub_type, region, province) VALUES ('CI-PERMS', 'rice', 'Central', 'Bangkok');
INSERT INTO mycotoxin_results (sample_id, toxin_code, value) SELECT id, 'AFB1', 1 FROM samples WHERE sample_id = 'CI-PERMS';
INSERT INTO sample_process_logs (sample_id, state) SELECT id, 'registered' FROM samples WHERE sample_id = 'CI-PERMS';
SELECT state FROM sample_process_logs LIMIT 1;
DELETE FROM samples WHERE sample_id = 'CI-PERMS';
ROLLBACK;
RESET ROLE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('agriscan_app','agriscan_backup','agriscan_migrator')
             AND (rolsuper OR rolcreatedb OR rolcreaterole))
     OR has_schema_privilege('agriscan_app','public','CREATE')
     OR has_table_privilege('agriscan_app','goose_db_version','UPDATE')
     OR has_column_privilege('agriscan_app','users','role','UPDATE')
     OR has_table_privilege('agriscan_backup','samples','INSERT')
     OR NOT has_table_privilege('agriscan_backup','samples','SELECT') THEN
    RAISE EXCEPTION 'Unexpected role privileges';
  END IF;
END $$;
SQL
pg_dump --role=agriscan_backup -Fc --no-owner "$target" >/dev/null

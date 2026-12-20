#!/usr/bin/env bash
set -euo pipefail
# The CI database and its empty restore target are isolated to this runner.
[[ "$DATABASE_URL" == 'postgres://agriscan:agriscan@127.0.0.1:5436/agriscan?sslmode=disable' && ${GITHUB_ACTIONS:-} == true ]] || {
  echo "Restore drill requires the isolated Actions service" >&2
  exit 1
}
client() {
  docker run --rm -i --network host --entrypoint "$1" agriscan:ci "${@:2}"
}
for tool in pg_dump pg_restore; do
  client "$tool" --version | grep -E 'PostgreSQL\) 16\.'
done
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 <<'SQL'
CREATE DATABASE restore_check TEMPLATE template0;
WITH sample AS (
  INSERT INTO samples (sample_id, sub_type, region, province)
  VALUES ('CI-RESTORE', 'rice', 'Central', 'Bangkok') RETURNING id
)
INSERT INTO mycotoxin_results (sample_id, toxin_code, value)
SELECT id, 'AFB1', 0.00001 FROM sample;
SQL
target="${DATABASE_URL%/*}/restore_check?sslmode=disable"
[[ "$target" != "$DATABASE_URL" ]]
counts='SELECT (SELECT count(*) FROM samples), (SELECT count(*) FROM mycotoxin_results)'
expected=$(psql "$DATABASE_URL" -XAtc "$counts")
dump=$(mktemp)
trap 'rm -f "$dump"' EXIT
client pg_dump -Fc --no-owner "$DATABASE_URL" > "$dump"
client pg_restore --list < "$dump" >/dev/null
client pg_restore --exit-on-error --no-owner -d "$target" < "$dump"
actual=$(psql "$target" -XAtc "$counts")
[[ "$actual" == "$expected" ]]
value=$(psql "$target" -XAtc "SELECT value FROM mycotoxin_results r JOIN samples s ON s.id = r.sample_id WHERE s.sample_id = 'CI-RESTORE'")
[[ "$value" == 0.00001 ]]

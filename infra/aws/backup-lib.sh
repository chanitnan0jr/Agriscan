# Shared logical-backup helpers, sourced by deploy and backup-db (no shebang, never executed).
# shellcheck shell=bash
# Caller provides: compose (array), env_file (path), BACKUP_BUCKET and AWS_REGION for aws.

# Pass a single credential to each one-off container without putting it in argv.
db_client() {
  local role=$1 password
  # shellcheck disable=SC2154
  password=$(sed -n "s/^${role^^}_PASSWORD=//p" "$env_file")
  [[ "$password" =~ ^[a-fA-F0-9]{32,128}$ ]] || { echo "Invalid $role password format" >&2; return 1; }
  # shellcheck disable=SC2154
  DATABASE_URL="postgres://agriscan_$role:$password@db:5432/agriscan?sslmode=disable" \
    "${compose[@]}" run --rm --no-deps -T -e DATABASE_URL --entrypoint sh api -ec "$2"
}

# shellcheck disable=SC2016
psql_cmd='exec psql -d "$DATABASE_URL" -XqAt -v ON_ERROR_STOP=1'

# backup_dump <s3-key>: dump under the shared advisory lock, verify the archive, upload it.
# Prints the S3 URI on stdout only after the upload succeeded.
# Needs $work, a scratch directory owned by the caller.
backup_dump() {
  # shellcheck disable=SC2154
  db_client backup "$psql_cmd" > "$work/db.dump" <<'SQL'
SELECT pg_advisory_lock(26116001) \g /dev/null
\! pg_dump -Fc --no-owner --dbname="$DATABASE_URL"
\if :SHELL_ERROR
  SELECT 1/0;
\endif
SQL
  db_client backup 'pg_restore --list' < "$work/db.dump" >/dev/null
  aws s3 cp "$work/db.dump" "s3://${BACKUP_BUCKET:?}/$1" --only-show-errors &&
    printf 's3://%s/%s\n' "$BACKUP_BUCKET" "$1"
}

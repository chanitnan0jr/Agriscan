#!/usr/bin/env bash
# Samples docker stats, API /tmp usage, and PostgreSQL connections to CSV.
# Usage: monitor-stats.sh <api_ctr> <db_ctr> <db_user> <db_name> <out_csv> [interval_sec]
set -euo pipefail

API_CTR="$1"; DB_CTR="$2"; DB_USER="$3"; DB_NAME="$4"; OUT_CSV="$5"; INTERVAL="${6:-1}"
mkdir -p "$(dirname "$OUT_CSV")"
echo "ts,api_cpu_pct,api_mem_mib,api_tmp_kib,db_cpu_pct,db_mem_mib,pg_total_conns,pg_active_conns" > "$OUT_CSV"

to_mib() {
    awk -v b="$(numfmt --from=auto "${1%B}" 2>/dev/null || echo 0)" 'BEGIN { printf "%.2f", b / 1048576 }'
}

parse_pair() {
    local cpu="${1%%|*}" used="${1#*|}"
    printf "%s,%s" "${cpu%%%}" "$(to_mib "${used%% / *}")"
}

while true; do
    TS="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    mapfile -t LINES < <(docker stats --no-stream --format '{{.CPUPerc}}|{{.MemUsage}}' "$API_CTR" "$DB_CTR" 2>/dev/null || true)
    API_PAIR="$(parse_pair "${LINES[0]:-0%|0B / 0B}")"
    DB_PAIR="$(parse_pair "${LINES[1]:-0%|0B / 0B}")"
    TMP_KIB="$(docker exec "$API_CTR" df -k /tmp 2>/dev/null | awk 'NR==2 {print $3}' || echo 0)"
    PG_ROW="$(docker exec "$DB_CTR" psql -U "$DB_USER" -d "$DB_NAME" -tAc \
        "SELECT count(*) || ',' || count(*) FILTER (WHERE state = 'active') FROM pg_stat_activity WHERE datname = current_database();" 2>/dev/null || echo "0,0")"
    echo "${TS},${API_PAIR},${TMP_KIB:-0},${DB_PAIR},${PG_ROW:-0,0}" >> "$OUT_CSV"
    sleep "$INTERVAL"
done

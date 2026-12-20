#!/usr/bin/env bash
set -euo pipefail

if [[ ${1:-} == --help && $# -eq 1 ]]; then
  printf 'Usage: %s\nSeed development accounts and mock samples in the local Compose database. Run migrations first.\n' "$0"
  exit 0
fi
if [[ $# -ne 0 ]]; then
  printf 'Usage: %s [--help]\n' "$0" >&2
  exit 2
fi

if ! command -v docker >/dev/null; then
  printf 'Docker with the Compose plugin is required.\n' >&2
  exit 1
fi

context_host=$(docker context inspect --format '{{.Endpoints.docker.Host}}')
if [[ $context_host != unix://* || ${DOCKER_HOST:-$context_host} != unix://* ]]; then
  printf 'Use a local Docker context to seed development data.\n' >&2
  exit 1
fi

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo_dir=$(dirname -- "$script_dir")

if ! grep -qx 'VITE_DEV_ACCOUNTS=true' "$repo_dir/.env" 2>/dev/null; then
  printf 'Dev accounts are off. Set VITE_DEV_ACCOUNTS=true in %s first.\n' "$repo_dir/.env" >&2
  exit 1
fi

docker compose --project-directory "$repo_dir" -f "$repo_dir/docker-compose.yml" exec -T db \
  sh -ec 'exec psql -X -w -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  < "$script_dir/seed-dev.sql"

printf 'Development seed finished. See README.md for login details.\n'

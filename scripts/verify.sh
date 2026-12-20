#!/usr/bin/env bash
# Single quality gate for agents, hooks and CI.
# Usage: scripts/verify.sh [backend|frontend] [--full]
#   no target  → both;  --full → also run mutation testing (gremlins, Stryker)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$HOME/go/bin:$HOME/.bun/bin:$PATH"

target="all"
full=0
for arg in "$@"; do
  case "$arg" in
    backend | frontend) target="$arg" ;;
    --full) full=1 ;;
    *) echo "usage: scripts/verify.sh [backend|frontend] [--full]" >&2; exit 64 ;;
  esac
done

if [[ -z "${DATABASE_URL:-}" && -f "$ROOT/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env"
  set +a
fi

step() { printf '\n==> %s\n' "$*"; }
fail() { printf 'FAIL: %b\n' "$*" >&2; exit 1; }

# Every source file needs a sibling test file (1:1 pairing).
check_go_pairing() {
  local missing
  missing="$(find . -name '*.go' ! -name '*_test.go' | while read -r f; do
    [[ -f "${f%.go}_test.go" ]] || echo "$f"
  done)"
  [[ -z "$missing" ]] || fail "Go files without _test.go:\n$missing"
}

check_ts_pairing() {
  local missing
  missing="$(find src \( -name '*.ts' -o -name '*.tsx' \) \
      ! -name '*.test.ts' ! -name '*.test.tsx' ! -name '*.d.ts' \
      ! -path 'src/main.tsx' ! -path 'src/testSetup.ts' | while read -r f; do
    base="${f%.*}"
    [[ -f "$base.test.ts" || -f "$base.test.tsx" ]] || echo "$f"
  done)"
  [[ -z "$missing" ]] || fail "TS files without .test.ts(x):\n$missing"
}

verify_backend() {
  cd "$ROOT/backend"
  step "backend: 1:1 test pairing"
  check_go_pairing

  step "backend: gofmt"
  local unformatted
  unformatted="$(gofmt -l .)"
  [[ -z "$unformatted" ]] || fail "gofmt needed:\n$unformatted"

  step "backend: go test -race + coverage"
  go test -race -count=1 -coverprofile=coverage.out ./...
  local total
  total="$(go tool cover -func=coverage.out | awk '/^total:/ {print $NF}')"
  echo "total coverage: $total"
  [[ "$total" == "100.0%" ]] || fail "coverage $total, need 100.0% (skipped PG tests? check DATABASE_URL)"

  awk 'NR > 1 && $2 > 0 && $3 == 0 { print; missed=1 } END { exit (NR < 2 || missed) }' coverage.out

  step "backend: golangci-lint"
  golangci-lint run ./...

  step "backend: govulncheck"
  govulncheck ./...

  if ((full)); then
    step "backend: gremlins (mutation >= 90%)"
    gremlins unleash --timeout-coefficient=5 --threshold-efficacy=90 ./...
  fi
}

verify_frontend() {
  cd "$ROOT/frontend"
  step "frontend: 1:1 test pairing"
  check_ts_pairing

  step "frontend: typecheck";  bun run typecheck
  step "frontend: lint";       bun run lint
  step "frontend: test + 100% coverage per file"; bun run test
  step "frontend: build";      bun run build

  if ((full)); then
    step "frontend: Stryker (mutation >= 90%)"
    bun run test:mutation
  fi
}

case "$target" in
  backend) verify_backend ;;
  frontend) verify_frontend ;;
  all) verify_backend; verify_frontend ;;
esac

printf '\nPASS: %s\n' "$target"

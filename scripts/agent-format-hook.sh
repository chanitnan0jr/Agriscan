#!/usr/bin/env bash
# Claude Code PostToolUse hook (Edit|Write): format Go, lint frontend TS on the edited file.
# Exit 2 sends stderr back to the agent so it fixes lint issues right away.
set -uo pipefail

export PATH="$HOME/go/bin:$HOME/.bun/bin:$PATH"
file="$(jq -r '.tool_input.file_path // empty')"
[[ -n "$file" && -f "$file" ]] || exit 0

case "$file" in
  *.go)
    gofmt -w "$file"
    ;;
  */frontend/src/*.ts | */frontend/src/*.tsx)
    cd "${file%%/frontend/src/*}/frontend" || exit 0
    if ! out="$(bunx oxlint --deny-warnings "$file" 2>&1)"; then
      printf 'oxlint failed for %s:\n%s\n' "$file" "$out" >&2
      exit 2
    fi
    ;;
esac
exit 0

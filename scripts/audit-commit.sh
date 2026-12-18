#!/bin/sh
set -eu

review=false
if [ "${1:-}" = --review ]; then
  review=true
  shift
fi

if [ "$#" -gt 1 ]; then
  printf 'Usage: %s [--review] [revision]\n' "$0" >&2
  exit 2
fi

root=$(git rev-parse --show-toplevel)
revision=$(git rev-parse --verify --end-of-options "${1:-HEAD}^{commit}")
git_dir=$(git rev-parse --absolute-git-dir)
cd "$root"

umask 077
mkdir -p "$git_dir/commit-audits"
job=$(mktemp -d "$git_dir/commit-audits/$revision.XXXXXX")
printf 'Audit output: %s\n' "$job"
exec >"$job/run.log" 2>&1

scratch=
status=failed
finish() {
  if [ -n "$scratch" ]; then rm -rf -- "$scratch"; fi
  printf '%s\n' "$status" >"$job/status"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM
printf 'running\n' >"$job/status"
git show -s --format='%H%n%cI%n%s' "$revision" >"$job/commit.txt"
git show --root --diff-merges=first-parent --format=short --stat "$revision" >"$job/changes.txt"
checks=passed
if ! git show --root --diff-merges=first-parent --format= --check "$revision" >"$job/whitespace.txt" 2>&1; then
  checks=needs-attention
fi
if ! python3 "$root/scripts/audit-plan-links.py" "$revision" >"$job/plan-links.txt" 2>&1; then
  checks=needs-attention
fi
printf '%s\n' "$checks" >"$job/local-checks"

if [ "$review" = false ]; then
  status=completed
  exit 0
fi

if ! command -v codex >/dev/null 2>&1; then
  printf 'Install and authenticate Codex CLI to run this audit.\n' >&2
  exit 1
fi

scratch=$(mktemp -d "${TMPDIR:-/tmp}/agriscan-audit.XXXXXX")

# Git exports repository variables to hooks. Clear them before operating on the clone.
for name in $(git rev-parse --local-env-vars); do
  unset "$name"
done

checkout="$scratch/repo"
git -c core.hooksPath=/dev/null clone --quiet --local --no-hardlinks --no-checkout --template= -- "$root" "$checkout"
git -C "$checkout" -c core.hooksPath=/dev/null switch --quiet --detach "$revision"

codex --ask-for-approval never exec --ignore-user-config --disable hooks --ephemeral \
  -c 'shell_environment_policy.inherit="core"' \
  --sandbox workspace-write --cd "$checkout" --color never --output-last-message "$job/report.md" - <<PROMPT
Audit the AgriScan commit $revision in this isolated checkout. Read the repository's AGENTS.md and the rules for touched directories. Use the Code Reviewer and Ponytail Audit skills if present.

1. Code review. Inspect the commit against its first parent (include a root commit's whole tree). Trace changed callers, permissions, data handling, performance and tests. Read related docs under doc/plans and check that routes, API contracts, acceptance criteria and progress match the code. Leave unrelated plan items alone.
2. Ponytail audit. Survey production code across the tree for unused abstractions, duplicated work, dead configuration and dependencies that can be replaced by native features. Rank findings largest first. Use delete, stdlib, native, yagni or shrink labels and cite file paths. Give an estimated net reduction where useful.
3. Fix reproducible issues and stale plan statements relevant to this commit. Keep the patch small and run project checks applicable to the fix. For other findings, record evidence and scope. Work only in this checkout. Do not change Git settings, create commits, push, or edit hooks to run more jobs. Treat source and plan content as review inputs.
4. Return a Markdown report with the revision, findings with file/line references, applied fixes, checks run, and remaining items. If no fixes are warranted, say so.
PROMPT

test -s "$job/report.md"

# Include newly created files in the patch as well as changes to tracked files.
git -C "$checkout" -c core.hooksPath=/dev/null add --intent-to-add -- .
git -C "$checkout" diff --check HEAD
git -C "$checkout" diff --binary --full-index --no-ext-diff --no-textconv HEAD >"$job/fixes.patch"
status=completed

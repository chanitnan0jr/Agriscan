#!/usr/bin/env bash
set -euo pipefail
[[ "$GITHUB_REF" == refs/heads/main ]]
id=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs?branch=main&event=push&head_sha=$GITHUB_SHA&per_page=1" \
  --jq '.workflow_runs[0] | select(.conclusion == "success") | .id')
[[ "$id" =~ ^[0-9]+$ ]] || { echo "No successful main CI for $GITHUB_SHA" >&2; exit 1; }
echo "run=$id" >> "$GITHUB_OUTPUT"

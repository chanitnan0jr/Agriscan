#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export INSTANCE_ID=i-example DOCUMENT=Deploy PATH="$work:$PATH"
cat > "$work/aws" <<'STUB'
#!/usr/bin/env bash
set -eu
case "$2" in
  send-command)
    [[ "$*" == *"--document-name Deploy --instance-ids i-example"* ]]
    echo command-id ;;
  get-command-invocation)
    [[ "$*" == *"--command-id command-id --instance-id i-example"* ]]
    if [[ "$RESULT" == retry && ! -f "$MARKER" ]]; then
      touch "$MARKER"
      echo InvocationDoesNotExist >&2
      exit 1
    fi
    if [[ "$RESULT" == retry ]]; then echo Success; else echo "$RESULT"; fi ;;
  *) exit 2 ;;
esac
STUB
printf '#!/bin/sh\nexit 0\n' > "$work/sleep"
chmod +x "$work/aws" "$work/sleep"
RESULT=retry MARKER="$work/retried" bash ssm.sh
test -f "$work/retried"
for status in Failed Cancelled TimedOut; do
  if RESULT="$status" bash ssm.sh > "$work/result" 2>&1; then
    exit 1
  fi
  grep -Fq "SSM failed ($status)" "$work/result"
done
if RESULT=InProgress bash ssm.sh > "$work/result" 2>&1; then
  exit 1
fi
grep -Fq 'SSM timed out' "$work/result"

#!/usr/bin/env bash
set -euo pipefail
command_id=$(aws ssm send-command --document-name "${DOCUMENT:?}" --instance-ids "${INSTANCE_ID:?}" \
  --timeout-seconds 120 --query Command.CommandId --output text "$@")
echo "SSM command $command_id"
for attempt in {1..125}; do
  if ! status=$(aws ssm get-command-invocation --command-id "$command_id" --instance-id "$INSTANCE_ID" \
      --query Status --output text 2>&1); then
    [[ "$status" == *InvocationDoesNotExist* && "$attempt" -le 6 ]] || { echo "$status" >&2; exit 1; }
    status=Pending
  fi
  case "$status" in
    Success) exit 0 ;;
    Pending|InProgress|Delayed) sleep 10 ;;
    *) echo "SSM failed ($status)" >&2; exit 1 ;;
  esac
done
echo 'SSM timed out. Check command status before retrying.' >&2
exit 1

#!/usr/bin/env bash
# Run on Ubuntu Nitro hosts before the first production Compose start.
set -euo pipefail
if [[ $EUID != 0 || ! ${1:-} =~ ^vol-[0-9a-f]+$ || $# -gt 2 || ! ${2:-} =~ ^(--initialize)?$ ]]; then
  echo 'Usage: sudo bash mount-database.sh vol-... [--initialize]' >&2
  exit 2
fi

device="/dev/disk/by-id/nvme-Amazon_Elastic_Block_Store_${1/-/}"
target=/srv/agriscan-db
[[ -b "$device" ]] || { echo "Missing EBS device $device" >&2; exit 1; }
if [[ ${2:-} == --initialize ]]; then
  # Only initialize an explicitly selected new disk without signatures.
  signatures=$(wipefs --noheadings --output TYPE "$device")
  [[ -z "$signatures" ]] || { echo 'Existing disk signature detected' >&2; exit 1; }
  mkfs.ext4 "$device"
fi
[[ $(blkid -s TYPE -o value "$device") == ext4 ]]
uuid=$(blkid -s UUID -o value "$device")
mkdir -p "$target"
entry="UUID=$uuid $target ext4 defaults,nofail 0 2"
if ! grep -Fxq "$entry" /etc/fstab; then
  if findmnt --fstab --mountpoint "$target" >/dev/null || mountpoint -q "$target" || [[ -n $(ls -A "$target") ]]; then
    echo "Check existing mount or files at $target" >&2
    exit 1
  fi
  echo "$entry" >> /etc/fstab
fi
mkdir -p /etc/systemd/system/docker.service.d
cat > /etc/systemd/system/docker.service.d/agriscan-db.conf <<UNIT
[Unit]
RequiresMountsFor=$target
[Service]
ExecStartPre=/usr/bin/findmnt --mountpoint $target --source UUID=$uuid
UNIT
systemctl daemon-reload
mountpoint -q "$target" || mount "$target"
findmnt --mountpoint "$target" --source "UUID=$uuid"
if [[ ${2:-} == --initialize ]]; then
  install -d -o 10001 -g 10001 -m 0700 "$target/postgres"
elif ! grep -qx 16 "$target/postgres/PG_VERSION"; then
  echo 'Expected an existing PostgreSQL 16 cluster. Check the volume before starting Compose.' >&2
  exit 1
fi

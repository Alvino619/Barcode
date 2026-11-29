#!/usr/bin/env bash
# Run on the florist host with an environment supplied by the operator; see README.md.
set -Eeuo pipefail
umask 077

: "${PGHOST:?Set the florist PostgreSQL host}"
: "${PGDATABASE:?Set the florist database name}"
: "${PGUSER:?Set the florist database role}"
: "${FLORIST_SERVICE:?Set the florist application systemd service}"
: "${FLORIST_CLEANUP_TIMER:?Set the florist cleanup systemd timer}"
: "${FLORIST_CLEANUP_SERVICE:?Set the florist cleanup systemd service}"
: "${FLORIST_MEDIA_DIR:?Set the dedicated florist media directory}"
: "${BACKUP_WORK_DIR:?Set a private, encrypted local scratch directory}"
: "${BACKUP_REMOTE:?Set an operator-configured off-site rclone destination}"
: "${AGE_RECIPIENT:?Set the age public recipient}"

[[ "$PGDATABASE" == florist_cms && "$PGUSER" == florist_cms_app ]] || { echo 'Wrong database or role' >&2; exit 1; }
[[ "$FLORIST_SERVICE" == *florist*.service && "$FLORIST_CLEANUP_SERVICE" == *florist*.service && "$FLORIST_CLEANUP_TIMER" == *florist*.timer && "$FLORIST_SERVICE" != "$FLORIST_CLEANUP_SERVICE" ]] || { echo 'Service names must identify distinct florist units' >&2; exit 1; }
[[ "$BACKUP_REMOTE" == *:* && "$BACKUP_REMOTE" != *'..'* && "$BACKUP_REMOTE" != */ ]] || { echo 'Set an rclone remote and dedicated backup prefix without a trailing slash' >&2; exit 1; }
[[ -d "$FLORIST_MEDIA_DIR" && -d "$BACKUP_WORK_DIR" ]] || { echo 'Media or scratch directory missing' >&2; exit 1; }

# Avoid overlapping backups and hold the lock even after the application restarts.
exec 9>"$BACKUP_WORK_DIR/backup.lock"
flock -n 9 || { echo 'Another backup is running' >&2; exit 1; }
work=$(mktemp -d "$BACKUP_WORK_DIR/florist-backup.XXXXXXXX")
app_stopped=0
timer_stopped=0
restore_services() {
  local failed=0
  if (( app_stopped )); then
    if systemctl start "$FLORIST_SERVICE"; then app_stopped=0; else failed=1; fi
  fi
  if (( timer_stopped )); then
    if systemctl start "$FLORIST_CLEANUP_TIMER"; then timer_stopped=0; else failed=1; fi
  fi
  return "$failed"
}
finish() {
  local status=$?
  trap - EXIT
  set +e
  if ! restore_services; then echo 'ALERT: failed to restart florist service or cleanup timer' >&2; status=1; fi
  rm -rf -- "$work" || { echo 'ALERT: failed to remove backup scratch data' >&2; status=1; }
  exit "$status"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM

identity=$(psql -XAt -v ON_ERROR_STOP=1 -c "SELECT current_database() || ':' || current_user")
[[ "$identity" == florist_cms:florist_cms_app ]] || { echo 'Connected to unexpected database or role' >&2; exit 1; }
systemctl is-active --quiet "$FLORIST_SERVICE" || { echo 'Florist application is not active; refusing backup' >&2; exit 1; }
if systemctl is-active --quiet "$FLORIST_CLEANUP_TIMER"; then
  timer_stopped=1
  systemctl stop "$FLORIST_CLEANUP_TIMER"
fi
# Stop a currently running cleanup and wait for it to exit before stopping the app.
systemctl stop "$FLORIST_CLEANUP_SERVICE"
app_stopped=1
systemctl stop "$FLORIST_SERVICE"

pg_dump --format=custom --no-owner --no-acl --file="$work/database.dump"
tar -C "$FLORIST_MEDIA_DIR" -cf "$work/media.tar" .
(cd "$work" && sha256sum database.dump media.tar > SHA256SUMS)
# The application can resume once both components have been captured consistently.
restore_services || { echo 'ALERT: could not restart florist services' >&2; exit 1; }

stamp=$(date -u +%Y-%m-%dT%H%M%SZ)
archive="$work/florist-$stamp.tar.age"
tar -C "$work" -cf - database.dump media.tar SHA256SUMS | age -r "$AGE_RECIPIENT" -o "$archive"
local_hash=$(sha256sum "$archive" | cut -d ' ' -f 1)
copy_and_verify() {
  local destination=$1 remote_hash
  rclone copyto --immutable "$archive" "$destination"
  remote_hash=$(rclone cat "$destination" | sha256sum | cut -d ' ' -f 1)
  [[ "$local_hash" == "$remote_hash" ]] || { echo "ALERT: remote checksum mismatch: $destination" >&2; return 1; }
}
copy_and_verify "$BACKUP_REMOTE/daily/$(basename "$archive")"
if [[ $(date -u +%u) == 1 ]]; then
  copy_and_verify "$BACKUP_REMOTE/weekly/$(basename "$archive")"
fi
printf 'Verified encrypted backup: %s (SHA-256 %s)\n' "$stamp" "$local_hash"

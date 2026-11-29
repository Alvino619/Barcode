#!/usr/bin/env bash
# Docker Compose florist deployment only. See ops/README.md for the operator contract.
set -Eeuo pipefail
umask 077

: "${PGHOST:?Set the florist PostgreSQL host}"
: "${PGDATABASE:?Set the florist database}"
: "${PGUSER:?Set the florist database role}"
: "${FLORIST_CLEANUP_TIMER:?Set the florist cleanup timer}"
: "${FLORIST_CLEANUP_SERVICE:?Set the florist cleanup service}"
: "${FLORIST_MEDIA_HOST_DIR:?Set the dedicated florist media directory}"
: "${BACKUP_WORK_DIR:?Set an encrypted private scratch directory}"
: "${BACKUP_REMOTE:?Set a dedicated off-site rclone prefix}"
: "${AGE_RECIPIENT:?Set the age public recipient}"
[[ $PGDATABASE == florist && $PGUSER == florist_app ]] || { echo 'Wrong database or role' >&2; exit 1; }
[[ $FLORIST_CLEANUP_TIMER == *florist*.timer && $FLORIST_CLEANUP_SERVICE == *florist*.service ]] || { echo 'Cleanup units must be dedicated to florist' >&2; exit 1; }
[[ $BACKUP_REMOTE == *:* && $BACKUP_REMOTE != *'..'* && $BACKUP_REMOTE != */ ]] || { echo 'Invalid dedicated rclone prefix' >&2; exit 1; }
[[ $FLORIST_MEDIA_HOST_DIR == /* && -d $FLORIST_MEDIA_HOST_DIR && ! -L $FLORIST_MEDIA_HOST_DIR && $BACKUP_WORK_DIR == /* && -d $BACKUP_WORK_DIR ]] || { echo 'Media and scratch must be existing absolute directories; media must not be a symlink' >&2; exit 1; }
media=$(realpath -e -- "$FLORIST_MEDIA_HOST_DIR")
scratch=$(realpath -e -- "$BACKUP_WORK_DIR")
[[ $media != / && $scratch != / && $scratch != "$media" && $scratch != "$media/"* && $media != "$scratch/"* ]] || { echo 'Scratch and media must be separate directories' >&2; exit 1; }
exec 9>"$scratch/docker-backup.lock"
flock -n 9 || { echo 'Another Docker backup is running' >&2; exit 1; }
work=$(mktemp -d "$scratch/florist-backup.XXXXXXXX")
app_stopped=0 timer_stopped=0 container_id=
restore_services() {
  local failed=0
  if (( app_stopped )); then
    if docker start "$container_id" >/dev/null; then app_stopped=0; else failed=1; fi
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
  if ! restore_services; then echo 'ALERT: failed to restart florist container or cleanup timer' >&2; status=1; fi
  rm -rf -- "$work" || { echo 'ALERT: failed to remove plaintext scratch data' >&2; status=1; }
  exit "$status"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM

identity=$(psql -XAt -v ON_ERROR_STOP=1 -c 'SELECT current_database() || '"'"':'"'"' || current_user')
[[ $identity == florist:florist_app ]] || { echo 'Connected to unexpected database or role' >&2; exit 1; }
container_list=$(docker ps -q --filter label=com.docker.compose.project=florist-cms --filter label=com.docker.compose.service=florist)
[[ -n $container_list && $container_list != *$'\n'* ]] || { echo 'Expected exactly one running florist container and no running cleanup containers' >&2; exit 1; }
container_id=$container_list
mount_source=$(docker inspect --format '{{range .Mounts}}{{if and (eq .Type "bind") (eq .Destination "/var/lib/florist/media")}}{{.Source}}{{end}}{{end}}' "$container_id")
[[ -n $mount_source && $(realpath -e -- "$mount_source") == "$media" ]] || { echo 'Container media bind mount does not match the requested directory' >&2; exit 1; }
[[ $(systemctl show --property=LoadState --value "$FLORIST_CLEANUP_TIMER") == loaded && $(systemctl show --property=LoadState --value "$FLORIST_CLEANUP_SERVICE") == loaded ]] || { echo 'Cleanup units must exist and be loaded' >&2; exit 1; }
if systemctl is-active --quiet "$FLORIST_CLEANUP_TIMER"; then
  timer_stopped=1
  systemctl stop "$FLORIST_CLEANUP_TIMER"
fi
systemctl stop "$FLORIST_CLEANUP_SERVICE"
# After stopping the scheduler and its service, refuse any running ops job
# and ensure the application is still the sole florist service container.
container_list=$(docker ps -q --filter label=com.docker.compose.project=florist-cms --filter label=com.docker.compose.service=florist)
[[ $container_list == "$container_id" ]] || { echo 'Unexpected running florist container' >&2; exit 1; }
ops_containers=$(docker ps -q --filter label=com.docker.compose.project=florist-cms --filter label=com.docker.compose.service=ops)
[[ -z $ops_containers ]] || { echo 'A florist ops container is still running' >&2; exit 1; }
app_stopped=1
docker stop "$container_id" >/dev/null
pg_dump --format=custom --no-owner --no-acl --file="$work/database.dump"
tar -C "$media" -cf "$work/media.tar" .
(cd "$work" && sha256sum database.dump media.tar > SHA256SUMS)
restore_services || { echo 'ALERT: could not restart florist services' >&2; exit 1; }
stamp=$(date -u +%Y-%m-%dT%H%M%SZ)
archive="$work/florist-$stamp.tar.age"
tar -C "$work" -cf - database.dump media.tar SHA256SUMS | age -r "$AGE_RECIPIENT" -o "$archive"
local_hash=$(sha256sum "$archive" | cut -d ' ' -f 1)
copy_and_verify() {
  local destination=$1 remote_hash
  rclone copyto --immutable "$archive" "$destination"
  remote_hash=$(rclone cat "$destination" | sha256sum | cut -d ' ' -f 1)
  [[ $local_hash == "$remote_hash" ]] || { echo "ALERT: remote checksum mismatch: $destination" >&2; return 1; }
}
copy_and_verify "$BACKUP_REMOTE/daily/$(basename "$archive")"
if [[ $(date -u +%u) == 1 ]]; then copy_and_verify "$BACKUP_REMOTE/weekly/$(basename "$archive")"; fi
printf 'Verified encrypted backup: %s (SHA-256 %s)\n' "$stamp" "$local_hash"

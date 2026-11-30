#!/usr/bin/env bash
# Deploy an existing florist-cms installation; see ops/README.md for the contract.
set +x
set -Eeuo pipefail
umask 077
unset PGPASSWORD

fail() { echo "deploy: $*" >&2; exit 1; }
: "${DEPLOY_REPO_URL:?Set the exact approved origin URL}"
: "${DEPLOY_BRANCH:?Set the approved branch name}"
: "${DEPLOY_COMMIT:?Set the full approved commit SHA}"
: "${FLORIST_ENV_FILE:?Set the absolute runtime environment file}"
: "${FLORIST_MEDIA_HOST_DIR:?Set the absolute florist media directory}"
: "${FLORIST_DB_NETWORK:?Set the approved database network}"
: "${FLORIST_OPS_IMAGE:?Set the currently deployed ops image}"
: "${BACKUP_WORK_DIR:?Set the private encrypted backup scratch directory}"
: "${BACKUP_REMOTE:?Set the dedicated florist rclone prefix}"
: "${AGE_RECIPIENT:?Set the age public recipient}"
: "${FLORIST_CLEANUP_TIMER:?Set the florist cleanup timer}"
: "${FLORIST_CLEANUP_SERVICE:?Set the florist cleanup service}"
: "${PGHOST:?Set the verified florist PostgreSQL host}"
: "${PGDATABASE:?Set the florist database}"
: "${PGUSER:?Set the florist database role}"
[[ ${DEPLOY_APPROVED:-} == yes && ${DEPLOY_SCHEMA_COMPATIBLE:-} == yes && ${DEPLOY_ROLLBACK_COMPATIBLE:-} == yes ]] || fail 'Approve the deploy and independently certify that both releases are compatible with the existing schema'
export FLORIST_PORT=${FLORIST_PORT:-3001}
[[ $FLORIST_PORT =~ ^[0-9]+$ ]] && (( 10#$FLORIST_PORT >= 1 && 10#$FLORIST_PORT <= 65535 )) || fail 'Invalid florist port'
[[ $DEPLOY_COMMIT =~ ^[0-9a-f]{40}$ ]] || fail 'DEPLOY_COMMIT must be a full lowercase SHA-1 commit'
[[ $DEPLOY_BRANCH =~ ^[a-zA-Z0-9][a-zA-Z0-9._/-]*$ && $DEPLOY_BRANCH != *..* ]] || fail 'Invalid branch name'
[[ $PGDATABASE == florist && $PGUSER == florist_app ]] || fail 'Wrong backup database or role'
[[ $FLORIST_CLEANUP_TIMER == *florist*.timer && $FLORIST_CLEANUP_SERVICE == *florist*.service ]] || fail 'Cleanup units must be dedicated to florist'
[[ $BACKUP_REMOTE == *:* && $BACKUP_REMOTE != *..* && $BACKUP_REMOTE != */ ]] || fail 'Invalid dedicated rclone prefix'
[[ $FLORIST_ENV_FILE == /* && -f $FLORIST_ENV_FILE && ! -L $FLORIST_ENV_FILE && $(stat -c '%a:%u' "$FLORIST_ENV_FILE") == "600:$(id -u)" ]] || fail 'Runtime environment file must be absolute, owned by this user, regular and mode 600'
[[ $BACKUP_WORK_DIR == /* && -d $BACKUP_WORK_DIR && ! -L $BACKUP_WORK_DIR && $(stat -c '%a:%u' "$BACKUP_WORK_DIR") == "700:$(id -u)" ]] || fail 'Backup scratch must be an existing private directory owned by this user with mode 700'
[[ $FLORIST_MEDIA_HOST_DIR == /* && -d $FLORIST_MEDIA_HOST_DIR && ! -L $FLORIST_MEDIA_HOST_DIR ]] || fail 'Media must be an existing absolute non-symlink directory'
if systemctl is-active --quiet "$FLORIST_CLEANUP_TIMER" || systemctl is-active --quiet "$FLORIST_CLEANUP_SERVICE"; then
  fail 'Stop the florist cleanup timer and service before deploying; reconfigure the scheduler for the new ops image before restarting it'
fi

site=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
repo=$(git -C "$site" rev-parse --show-toplevel)
[[ $site == "$repo/florist-site" ]] || fail 'Expected florist-site at the repository root'
cd "$repo"
[[ $(git remote get-url origin) == "$DEPLOY_REPO_URL" ]] || fail 'Origin URL differs from approved repository'
[[ $(git symbolic-ref --quiet --short HEAD) == "$DEPLOY_BRANCH" ]] || fail 'Current branch differs from approved branch'
[[ -z $(git status --porcelain --untracked-files=normal) ]] || fail 'Repository has tracked or untracked changes'
for path in "$BACKUP_WORK_DIR" "$FLORIST_MEDIA_HOST_DIR" "$(dirname -- "$FLORIST_ENV_FILE")"; do
  resolved=$(realpath -e -- "$path")
  [[ $resolved != "$repo" && $resolved != "$repo/"* ]] || fail 'Secrets, scratch and media must be outside the repository'
done
exec 9>"$BACKUP_WORK_DIR/deploy.lock"
flock -n 9 || fail 'Another florist deploy holds the lock'

# Fail closed rather than build on a host without the documented minimum headroom.
mem_kib=$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)
[[ $mem_kib =~ ^[0-9]+$ ]] && (( mem_kib >= 1048576 )) || fail 'At least 1 GiB available memory is required before building'
docker_root=$(docker info --format '{{.DockerRootDir}}')
for path in "$repo" "$BACKUP_WORK_DIR" "$docker_root"; do
  available=$(df -Pk -- "$path" | awk 'NR==2 {print $4}')
  [[ $available =~ ^[0-9]+$ ]] && (( available >= 5242880 )) || fail 'At least 5 GiB free is required on repository, backup and Docker filesystems'
done

old_id=$(docker ps -q --filter label=com.docker.compose.project=florist-cms --filter label=com.docker.compose.service=florist)
[[ -n $old_id && $old_id != *$'\n'* ]] || fail 'Expected exactly one running florist container'
[[ -z $(docker ps -q --filter label=com.docker.compose.project=florist-cms --filter label=com.docker.compose.service=ops) ]] || fail 'A florist ops container is running'
old_image=$(docker inspect --format '{{.Image}}' "$old_id")
[[ $old_image == sha256:* ]] && docker image inspect "$old_image" >/dev/null || fail 'Running image is unavailable locally'
mount=$(docker inspect --format '{{range .Mounts}}{{if and (eq .Type "bind") (eq .Destination "/var/lib/florist/media")}}{{.Source}}{{end}}{{end}}' "$old_id")
[[ -n $mount && $(realpath -e -- "$mount") == "$(realpath -e -- "$FLORIST_MEDIA_HOST_DIR")" ]] || fail 'Running media mount does not match'

snapshot=$(mktemp -d "$BACKUP_WORK_DIR/deploy.XXXXXXXX")
builder=
cleanup_builder() {
  if [[ -n $builder ]]; then
    if docker buildx rm "$builder" >/dev/null; then
      builder=
    else
      echo "ALERT: could not remove temporary builder $builder; remove only this builder after investigation" >&2
      return 1
    fi
  fi
}
cleanup_plaintext() {
  local status=$?
  trap - EXIT
  cleanup_builder || status=1
  rm -f -- "$snapshot/runtime.env" "$snapshot/container-inspect.json" || { echo 'ALERT: failed to remove plaintext configuration' >&2; status=1; }
  exit "$status"
}
trap cleanup_plaintext EXIT
trap 'exit 1' HUP INT TERM
cp -- "$site/compose.yaml" "$snapshot/compose.yaml"
cp -- "$site/compose.production.yaml" "$snapshot/compose.production.yaml"
cp -- "$FLORIST_ENV_FILE" "$snapshot/runtime.env"
docker inspect "$old_id" > "$snapshot/container-inspect.json"
printf '%s\n%s\n%s\n' "$(git rev-parse HEAD)" "$old_image" "$FLORIST_OPS_IMAGE" > "$snapshot/release.txt"
printf 'export FLORIST_MEDIA_HOST_DIR=%q\nexport FLORIST_DB_NETWORK=%q\nexport FLORIST_PORT=%q\n' "$FLORIST_MEDIA_HOST_DIR" "$FLORIST_DB_NETWORK" "$FLORIST_PORT" > "$snapshot/settings.env"
# The encrypted configuration backup includes container environment and is sensitive.
stamp=$(date -u +%Y%m%dT%H%M%SZ)-${snapshot##*.}
tar -C "$snapshot" -cf - compose.yaml compose.production.yaml runtime.env container-inspect.json release.txt settings.env | age -r "$AGE_RECIPIENT" -o "$snapshot/config.tar.age"
config_hash=$(sha256sum "$snapshot/config.tar.age" | cut -d ' ' -f 1)
rclone copyto --immutable "$snapshot/config.tar.age" "$BACKUP_REMOTE/deploy-config/$stamp.tar.age"
[[ $(rclone cat "$BACKUP_REMOTE/deploy-config/$stamp.tar.age" | sha256sum | cut -d ' ' -f 1) == "$config_hash" ]] || fail 'Remote configuration backup checksum mismatch'
printf 'Encrypted configuration backup: %s/deploy-config/%s.tar.age (SHA-256 %s)\n' "$BACKUP_REMOTE" "$stamp" "$config_hash"

# Fetch only the approved branch; never merge unrelated local work.
git fetch --no-tags origin "$DEPLOY_BRANCH"
[[ $(git rev-parse 'FETCH_HEAD^{commit}') == "$DEPLOY_COMMIT" ]] || fail 'Remote branch is not at the approved commit'
git merge-base --is-ancestor HEAD "$DEPLOY_COMMIT" || fail 'Approved commit is not a fast-forward'
[[ -z $(git diff --name-only HEAD "$DEPLOY_COMMIT" -- . ':(exclude)florist-site') ]] || fail 'Approved pull would change files outside florist-site'
git pull --ff-only --no-tags origin "$DEPLOY_BRANCH"
[[ $(git rev-parse HEAD) == "$DEPLOY_COMMIT" ]] || fail 'Checked out commit differs from approval'

export FLORIST_IMAGE="florist-cms:deploy-${DEPLOY_COMMIT:0:12}-${stamp,,}"
export FLORIST_OPS_IMAGE="florist-cms-ops:deploy-${DEPLOY_COMMIT:0:12}-${stamp,,}"
export FLORIST_ENV_FILE FLORIST_MEDIA_HOST_DIR FLORIST_DB_NETWORK
compose=(docker compose --env-file /dev/null --project-name florist-cms --project-directory "$site" -f "$site/compose.yaml" -f "$site/compose.production.yaml")
old_compose=(docker compose --env-file /dev/null --project-name florist-cms --project-directory "$snapshot" -f "$snapshot/compose.yaml" -f "$snapshot/compose.production.yaml")
"${compose[@]}" config --quiet || fail 'New Compose configuration is invalid'
# Isolate build resource usage; do not modify the active/default builder.
builder="florist-deploy-${stamp,,}"
if docker buildx inspect "$builder" >/dev/null 2>&1; then
  builder=
  fail 'Temporary builder name already exists'
fi
printf '[worker.oci]\n  max-parallelism = 1\n' > "$snapshot/buildkitd.toml"
docker buildx create --name "$builder" --driver docker-container \
  --driver-opt memory=1536m --driver-opt cpu-period=100000 --driver-opt cpu-quota=100000 \
  --buildkitd-config "$snapshot/buildkitd.toml" >/dev/null
docker buildx inspect --bootstrap "$builder" >/dev/null
builder_container="buildx_buildkit_${builder}0"
limits=$(docker inspect --format '{{.HostConfig.Memory}} {{.HostConfig.CpuPeriod}} {{.HostConfig.CpuQuota}} {{.State.Running}}' "$builder_container")
[[ $limits == '1610612736 100000 100000 true' ]] || fail 'Temporary builder resource limits are not enforced'
if ! docker exec "$builder_container" cat /etc/buildkit/buildkitd.toml | awk '
  /^[[:space:]]*\[/ { in_oci = ($0 ~ /^[[:space:]]*\[worker\.oci\][[:space:]]*$/); next }
  in_oci && /^[[:space:]]*max-parallelism[[:space:]]*=/ {
    count++
    if ($0 ~ /^[[:space:]]*max-parallelism[[:space:]]*=[[:space:]]*1[[:space:]]*$/) valid++
  }
  END { exit !(count == 1 && valid == 1) }
'; then
  fail 'Temporary builder parallelism configuration does not match'
fi
docker buildx build --builder "$builder" --platform linux/amd64 --load --target runtime -t "$FLORIST_IMAGE" "$site"
docker buildx build --builder "$builder" --platform linux/amd64 --load --target ops -t "$FLORIST_OPS_IMAGE" "$site"
cleanup_builder || fail 'Temporary builder cleanup failed'

# Match the database reached by the runtime URL to the independently approved
# pg_dump connection, without printing credentials or the connection details.
backup_identity=$(psql -XAt -v ON_ERROR_STOP=1 -c "SELECT current_database() || ':' || current_user || ':' || COALESCE(inet_server_addr()::text, 'local') || ':' || COALESCE(inet_server_port()::text, 'local')")
runtime_identity=$("${compose[@]}" --profile ops run --rm --no-deps -T ops node -e 'const {PrismaClient}=require("@prisma/client"); const p=new PrismaClient(); p.$queryRaw`SELECT current_database() || '\'':'\'' || current_user || '\'':'\'' || COALESCE(inet_server_addr()::text, '\''local'\'') || '\'':'\'' || COALESCE(inet_server_port()::text, '\''local'\'') AS identity`.then(r=>console.log(r[0].identity)).finally(()=>p.$disconnect())')
[[ $backup_identity == florist:florist_app:* && $runtime_identity == "$backup_identity" ]] || fail 'Runtime and backup database identities differ'
"$site/ops/docker-backup.sh"

# Schema compatibility is an operator prerequisite; deployment does not migrate.
timer_was_active=0
cutover_started=0
finished=0
restore_timer() {
  if (( timer_was_active )); then
    systemctl start "$FLORIST_CLEANUP_TIMER" && timer_was_active=0
  fi
}
health() {
  local id state attempt
  for ((attempt=0; attempt<30; attempt++)); do
    id=$(docker ps -q --filter label=com.docker.compose.project=florist-cms --filter label=com.docker.compose.service=florist)
    if [[ -n $id && $id != *$'\n'* ]]; then
      state=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$id")
      if [[ $state == healthy ]] && curl --fail --silent --show-error --max-time 3 "http://127.0.0.1:$FLORIST_PORT/api/health/live" >/dev/null && curl --fail --silent --show-error --max-time 3 "http://127.0.0.1:$FLORIST_PORT/api/health/ready" >/dev/null && curl --fail --silent --show-error --max-time 15 "http://127.0.0.1:$FLORIST_PORT/" >/dev/null; then return 0; fi
    fi
    sleep 5
  done
  return 1
}
finish() {
  local status=$?
  trap - EXIT HUP INT TERM
  set +e
  if (( ! finished && cutover_started )); then
    echo 'Deploy failed; restoring the previous florist image and configuration.' >&2
    export FLORIST_IMAGE="$old_image" FLORIST_OPS_IMAGE="$(tail -n 1 "$snapshot/release.txt")" FLORIST_ENV_FILE="$snapshot/runtime.env"
    if "${old_compose[@]}" config --quiet && "${old_compose[@]}" up -d --no-deps --no-build --force-recreate florist && health; then
      restore_timer || echo 'ALERT: failed to restart cleanup timer' >&2
    else
      "${old_compose[@]}" stop florist >/dev/null
      echo 'ALERT: rollback failed health check; florist and cleanup remain stopped.' >&2
    fi
    status=1
  elif (( ! finished )); then
    restore_timer || { echo 'ALERT: failed to restart cleanup timer' >&2; status=1; }
  fi
  # Retain only encrypted configuration backup, not plaintext credentials.
  cleanup_builder || status=1
  rm -f -- "$snapshot/runtime.env" "$snapshot/container-inspect.json" || { echo 'ALERT: failed to remove plaintext configuration' >&2; status=1; }
  exit "$status"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM
if systemctl is-active --quiet "$FLORIST_CLEANUP_TIMER"; then
  timer_was_active=1
  systemctl stop "$FLORIST_CLEANUP_TIMER"
fi
systemctl stop "$FLORIST_CLEANUP_SERVICE"
[[ -z $(docker ps -q --filter label=com.docker.compose.project=florist-cms --filter label=com.docker.compose.service=ops) ]] || fail 'A florist ops container is running'
[[ $(docker ps -q --filter label=com.docker.compose.project=florist-cms --filter label=com.docker.compose.service=florist) == "$old_id" ]] || fail 'Running florist container changed during deploy'
cutover_started=1
"${compose[@]}" stop florist
"${compose[@]}" up -d --no-deps --no-build --force-recreate florist
health || fail 'New florist release failed health checks'
restore_timer || fail 'Failed to restart cleanup timer'
finished=1
printf 'Deployed commit %s as %s; ops image %s; previous image %s. Config backup: %s\n' "$DEPLOY_COMMIT" "$FLORIST_IMAGE" "$FLORIST_OPS_IMAGE" "$old_image" "$snapshot/config.tar.age"

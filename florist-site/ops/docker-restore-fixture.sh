#!/usr/bin/env bash
# Restore a trusted, decrypted backup only into a dedicated Docker fixture.
set -Eeuo pipefail
umask 077
: "${FIXTURE_CONTAINER:?Set the dedicated fixture container name}"
: "${FIXTURE_DATABASE:?Set the empty fixture database}"
: "${FIXTURE_USER:?Set the dedicated fixture role}"
: "${FIXTURE_MEDIA_DIR:?Set the empty fixture media directory}"
: "${FIXTURE_BUNDLE:?Set the trusted, decrypted backup tar}"
: "${FIXTURE_CONFIRM:?Confirm container:database:user}"
[[ $FIXTURE_CONTAINER =~ ^florist-fixture-[a-zA-Z0-9][a-zA-Z0-9_.-]*$ && $FIXTURE_DATABASE =~ ^florist_fixture_[a-zA-Z0-9_]+$ && $FIXTURE_USER =~ ^florist_fixture_[a-zA-Z0-9_]+$ ]] || { echo 'Invalid dedicated fixture container, database or role name' >&2; exit 1; }
[[ $FIXTURE_CONFIRM == "$FIXTURE_CONTAINER:$FIXTURE_DATABASE:$FIXTURE_USER" ]] || { echo 'Fixture target confirmation mismatch' >&2; exit 1; }
[[ $FIXTURE_MEDIA_DIR == /* && -d $FIXTURE_MEDIA_DIR && ! -L $FIXTURE_MEDIA_DIR && $FIXTURE_BUNDLE == /* && -f $FIXTURE_BUNDLE && ! -L $FIXTURE_BUNDLE ]] || { echo 'Fixture media and bundle must be absolute existing non-symlink paths' >&2; exit 1; }
media=$(realpath -e -- "$FIXTURE_MEDIA_DIR")
bundle=$(realpath -e -- "$FIXTURE_BUNDLE")
[[ $media != / && $bundle != "$media/"* && -z $(ls -A -- "$media") ]] || { echo 'Fixture media must be empty and separate from the bundle' >&2; exit 1; }
# Refuse the shared production database container even if a target name is mistyped.
container_id=$(docker inspect --format '{{if and (eq .Name "/'"$FIXTURE_CONTAINER"'") (eq (index .Config.Labels "florist.fixture") "true") .State.Running}}{{.Id}}{{end}}' "$FIXTURE_CONTAINER")
[[ -n $container_id ]] || { echo 'Expected a running, explicitly labelled dedicated fixture container' >&2; exit 1; }
identity=$(docker exec "$container_id" psql -XAt -v ON_ERROR_STOP=1 -h /var/run/postgresql -U "$FIXTURE_USER" -d "$FIXTURE_DATABASE" -c "SELECT current_database() || ':' || current_user")
[[ $identity == "$FIXTURE_DATABASE:$FIXTURE_USER" ]] || { echo 'Connected to unexpected fixture database or role' >&2; exit 1; }
empty=$(docker exec "$container_id" psql -XAt -v ON_ERROR_STOP=1 -h /var/run/postgresql -U "$FIXTURE_USER" -d "$FIXTURE_DATABASE" -c "SELECT NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%') AND NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%');")
[[ $empty == t ]] || { echo 'Fixture database is not empty' >&2; exit 1; }
work=$(mktemp -d "$media/.restore.XXXXXXXX")
finish() { local status=$?; trap - EXIT; rm -rf -- "$work" || status=1; exit "$status"; }
trap finish EXIT
trap 'exit 1' HUP INT TERM
# Do not use tar extraction on unvalidated paths or special files. Both the
# plaintext bundle and the media directory must reside on encrypted storage.
python3 - "$bundle" "$work" <<'PY'
import hashlib
import os
import pathlib
import shutil
import sys
import tarfile

bundle, work = sys.argv[1:]
def fail(message):
    raise SystemExit(message)

def copy_member(archive, member, destination):
    source = archive.extractfile(member)
    if source is None:
        fail('Archive member cannot be read')
    with source, open(destination, 'xb') as target:
        shutil.copyfileobj(source, target)

with tarfile.open(bundle, 'r:') as archive:
    members = archive.getmembers()
    if len(members) != 3 or {m.name for m in members} != {'database.dump', 'media.tar', 'SHA256SUMS'} or any(not m.isfile() for m in members):
        fail('Invalid backup bundle members')
    for member in members:
        copy_member(archive, member, os.path.join(work, member.name))
with open(os.path.join(work, 'SHA256SUMS'), encoding='ascii') as stream:
    lines = stream.read().splitlines()
expected = {}
for line in lines:
    parts = line.split('  ', 1)
    if len(parts) != 2 or parts[1] not in ('database.dump', 'media.tar') or parts[1] in expected or len(parts[0]) != 64 or any(c not in '0123456789abcdef' for c in parts[0]):
        fail('Invalid checksum manifest')
    expected[parts[1]] = parts[0]
if len(expected) != 2:
    fail('Incomplete checksum manifest')
for name, digest in expected.items():
    actual = hashlib.sha256()
    with open(os.path.join(work, name), 'rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            actual.update(chunk)
    if actual.hexdigest() != digest:
        fail('Backup checksum mismatch')
root = pathlib.Path(work) / 'media'
root.mkdir()
with tarfile.open(os.path.join(work, 'media.tar'), 'r:') as archive:
    seen = set()
    for member in archive:
        path = pathlib.PurePosixPath(member.name)
        if path.is_absolute() or '..' in path.parts or not (member.isfile() or member.isdir()):
            fail('Unsafe media archive member')
        relative = str(path)
        if relative in seen:
            fail('Duplicate media archive member')
        seen.add(relative)
        target = root.joinpath(*path.parts)
        if member.isdir():
            target.mkdir(parents=True, exist_ok=True)
        else:
            if relative == '.':
                fail('Invalid media filename')
            target.parent.mkdir(parents=True, exist_ok=True)
            copy_member(archive, member, target)
PY
# A failed restore can leave this fixture partially populated; discard it rather
# than retrying against it. Never point this tool at a production recovery target.
docker exec -i "$container_id" pg_restore --exit-on-error --no-owner --no-acl -h /var/run/postgresql -U "$FIXTURE_USER" -d "$FIXTURE_DATABASE" < "$work/database.dump"
cp -R "$work/media/." "$media/"
printf 'Restored verified fixture %s:%s; validate records and media before discarding it.\n' "$FIXTURE_CONTAINER" "$FIXTURE_DATABASE"

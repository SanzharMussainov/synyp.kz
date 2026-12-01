#!/usr/bin/env bash
# libpq connection through PG* / private PGPASSFILE. Public encryption key only.
# With AVATAR_DIR the teacher photos are archived together with the database as one
# consistent pair: the exclusive advisory lock 709381, which photo writers take shared
# (src/modules/reviews/service.ts), is held in a separate session while pg_dump takes
# its snapshot and the photo directory is read. Photo uploads wait for those seconds.
# Prints the database archive name, then (with AVATAR_DIR) the photo archive name.
set -euo pipefail
umask 077
: "${PGDATABASE:?}" "${BACKUP_DIR:?}" "${BACKUP_RECIPIENT:?full GPG fingerprint}"
[[ "$BACKUP_RECIPIENT" =~ ^[A-Fa-f0-9]{40}$ ]] || exit 2
AVATAR_DIR=${AVATAR_DIR:-}
[[ -z "$AVATAR_DIR" || -d "$AVATAR_DIR" ]] || exit 2
mkdir -p -- "$BACKUP_DIR"
part=$(mktemp "$BACKUP_DIR/.partial.XXXXXXXX")
photos=$(mktemp "$BACKUP_DIR/.partial.XXXXXXXX")
lock_pid=""
cleanup() {
  rm -f -- "$part" "$photos"
  if [[ -n "$lock_pid" ]]; then kill "$lock_pid" 2>/dev/null || true; fi
}
trap cleanup EXIT
encrypt() { gpg --batch --trust-model always --encrypt --recipient "$BACKUP_RECIPIENT"; }

if [[ -n "$AVATAR_DIR" ]]; then
  # The holder session takes the lock and then waits for more input; its output is not
  # used. The lock is confirmed through pg_locks, independent of psql output buffering.
  coproc LOCK { PGAPPNAME=synyp-backup-lock psql -XAtq --no-password -v ON_ERROR_STOP=1 >/dev/null; }
  lock_pid=$LOCK_PID
  printf '%s\n' 'SELECT pg_advisory_lock(709381);' >&"${LOCK[1]}"
  locked=""
  for _ in $(seq 1 300); do
    held=$(psql -XAtq --no-password -c "SELECT count(*) FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE l.locktype = 'advisory' AND l.classid = 0 AND l.objid = 709381 AND l.objsubid = 1 AND l.mode = 'ExclusiveLock' AND l.granted AND a.application_name = 'synyp-backup-lock'")
    if [[ "$held" == 1 ]]; then locked=1; break; fi
    sleep 1
  done
  [[ -n "$locked" ]] || exit 3
fi
# synyp_admin.batch_grant only carries a TOTP step inside one confirmation transaction
# (migration 202611130005): its definition is kept, its data never enters a copy.
PGOPTIONS='-c default_transaction_read_only=on' pg_dump --format=custom --no-password \
  --exclude-table-data=synyp_admin.batch_grant | encrypt >"$part"
if [[ -n "$AVATAR_DIR" ]]; then
  tar --create --file=- --directory="$AVATAR_DIR" --numeric-owner . | encrypt >"$photos"
  # Ending the holder session releases the lock.
  printf '%s\n' '\q' >&"${LOCK[1]}"
  wait "$lock_pid" || true
  lock_pid=""
fi
stamp=$(date -u +%Y%m%dT%H%M%SZ)
name="synyp-$stamp-${part##*.}.dump.gpg"
mv -- "$part" "$BACKUP_DIR/$name"
(cd "$BACKUP_DIR" && sha256sum "$name" >"$name.sha256")
printf '%s\n' "$name"
if [[ -n "$AVATAR_DIR" ]]; then
  photo_name="synyp-avatars-$stamp-${photos##*.}.tar.gpg"
  mv -- "$photos" "$BACKUP_DIR/$photo_name"
  (cd "$BACKUP_DIR" && sha256sum "$photo_name" >"$photo_name.sha256")
  printf '%s\n' "$photo_name"
fi

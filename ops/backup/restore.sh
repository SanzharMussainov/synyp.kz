#!/usr/bin/env bash
# Restore only to a new, empty, explicitly named recovery DB; never overwrite.
set -euo pipefail
umask 077
: "${PGDATABASE:?}" "${PGHOST:?}"
[[ "$PGDATABASE" =~ ^synyp_restore_[a-z0-9_]+$ ]] || exit 2
archive=$(realpath -- "${1:?encrypted archive}")
base=$(basename -- "$archive")
[[ "$base" =~ ^synyp-[a-zA-Z0-9.-]+\.dump\.gpg$ ]] || exit 2
cd "$(dirname -- "$archive")"
expected=$(cut -d' ' -f1 "$base.sha256")
[[ "$expected" =~ ^[a-f0-9]{64}$ ]]
printf '%s  %s\n' "$expected" "$base" | sha256sum --check --status
[[ "$(psql -XAtqc "SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace")" == 0 ]]
# Validate the complete encrypted stream before creating any objects.
gpg --batch --decrypt "$archive" >/dev/null
gpg --batch --decrypt "$archive" | pg_restore --exit-on-error --single-transaction --no-owner --no-acl -d "$PGDATABASE"


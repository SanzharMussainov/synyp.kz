#!/usr/bin/env bash
# libpq connection through PG* / private PGPASSFILE. Public encryption key only.
set -euo pipefail
umask 077
: "${PGDATABASE:?}" "${BACKUP_DIR:?}" "${BACKUP_RECIPIENT:?full GPG fingerprint}"
[[ "$BACKUP_RECIPIENT" =~ ^[A-Fa-f0-9]{40}$ ]] || exit 2
mkdir -p -- "$BACKUP_DIR"
part=$(mktemp "$BACKUP_DIR/.partial.XXXXXXXX")
trap 'rm -f -- "$part"' EXIT
PGOPTIONS='-c default_transaction_read_only=on' pg_dump --format=custom --no-password |
 gpg --batch --trust-model always --encrypt --recipient "$BACKUP_RECIPIENT" >"$part"
name="synyp-$(date -u +%Y%m%dT%H%M%SZ)-${part##*.}.dump.gpg"
mv -- "$part" "$BACKUP_DIR/$name"
(cd "$BACKUP_DIR" && sha256sum "$name" >"$name.sha256")
printf '%s\n' "$name"


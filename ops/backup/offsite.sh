#!/usr/bin/env bash
# Dedicated SSH alias with pinned host key; remote account should be append-only.
set -euo pipefail
umask 077
: "${KZ_BACKUP_HOST:?approved Kazakhstan SSH alias}" "${KZ_BACKUP_PATH:?remote directory}" "${BACKUP_DIR:?}"
[[ "$KZ_BACKUP_HOST" =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ && "$KZ_BACKUP_PATH" =~ ^/[a-zA-Z0-9_./-]+$ ]]
name=${1:?basename of encrypted archive}
[[ "$name" =~ ^synyp-[a-zA-Z0-9.-]+\.(dump|tar)\.gpg$ ]]
cd "$BACKUP_DIR"
scp -B -o StrictHostKeyChecking=yes "$name" "$name.sha256" "$KZ_BACKUP_HOST:$KZ_BACKUP_PATH/"
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes "$KZ_BACKUP_HOST" "cd '$KZ_BACKUP_PATH' && sha256sum -c '$name.sha256'" >/dev/null


#!/usr/bin/env bash
# Deletes LOCAL encrypted archives older than BACKUP_KEEP_DAYS (default 30), always
# keeping the newest seven database archives and seven photo archives. Called by
# scheduled.sh only after the new copy reached the second storage. The second storage
# is append-only and is cleaned by its own owner.
set -euo pipefail
: "${BACKUP_DIR:?}"
days=${BACKUP_KEEP_DAYS:-30}
[[ "$days" =~ ^[0-9]+$ ]] && (( days >= 7 )) || { echo "prune: BACKUP_KEEP_DAYS must be 7 or more" >&2; exit 2; }
cd "$BACKUP_DIR"
for kind in 'synyp-[0-9]*.dump.gpg' 'synyp-avatars-*.tar.gpg'; do
  # Newest first; the first seven are kept whatever their age.
  mapfile -t files < <(ls -1t -- $kind 2>/dev/null || true)
  for file in "${files[@]:7}"; do
    if [[ -n "$(find . -maxdepth 1 -name "$file" -mtime +"$days" -print)" ]]; then
      rm -f -- "$file" "$file.sha256"
    fi
  done
done

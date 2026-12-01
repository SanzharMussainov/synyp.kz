#!/usr/bin/env bash
set -euo pipefail
cd /opt/synyp
# The backup prints the database archive and the photo archive of one consistent run.
mapfile -t archives < <(docker compose --env-file /etc/synyp/compose.env -f compose.production.yaml run --rm -T backup)
(( ${#archives[@]} == 2 )) || { echo "synyp backup: expected database and photo archives" >&2; exit 1; }
for archive in "${archives[@]}"; do
  bash ops/backup/offsite.sh "$archive"
done
# Old local archives go only after the new pair is safely in the second storage.
bash ops/backup/prune.sh


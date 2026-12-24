#!/usr/bin/env bash
set -euo pipefail
cd /opt/synyp
# The backup prints the database archive and the photo archive of one consistent run.
mapfile -t archives < <(docker compose --env-file /etc/synyp/compose.env -f compose.production.yaml run --rm -T backup)
(( ${#archives[@]} == 2 )) || { echo "synyp backup: expected database and photo archives" >&2; exit 1; }
if [[ "${BACKUP_PULL:-no}" == yes ]]; then
  # No second server: the owner's computer collects the archives and then writes the marker
  # offsite-last-success itself (scripts/pull-backups.ps1). Old archives are deleted only
  # while it does collect them: after a week without a pull everything is kept.
  if [[ -n "$(find "${BACKUP_DIR:?}/offsite-last-success" -maxdepth 0 -type f -mmin -10080 -print 2>/dev/null)" ]]; then
    bash ops/backup/prune.sh
  else
    echo "synyp backup: no recent pull, old archives are kept" >&2
  fi
  exit 0
fi
for archive in "${archives[@]}"; do
  bash ops/backup/offsite.sh "$archive"
done
# Marker for ops/monitor/check.sh: its age is the time since both archives of the last run
# were verified in the second storage. Holds only the archive names and the time.
marker="${BACKUP_DIR:?}/offsite-last-success"
# A marker that cannot be written (full disk) must not stop the cleanup below: the monitor
# reports the missing marker within 26 hours anyway.
{ printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${archives[*]}" >"$marker.tmp" && mv -f "$marker.tmp" "$marker"; } ||
  echo "synyp backup: offsite marker $marker was not written" >&2
# Old local archives go only after the new pair is safely in the second storage.
bash ops/backup/prune.sh


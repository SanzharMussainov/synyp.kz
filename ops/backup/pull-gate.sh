#!/usr/bin/env bash
# The only thing the backup key of the owner's computer may run (scripts/pull-backups.ps1).
# Installed as /usr/local/sbin/synyp-backup-gate, owner root, and named in authorized_keys:
#   restrict,command="/usr/local/sbin/synyp-backup-gate" ssh-ed25519 AAAA... synyp-backup-pull
# sshd puts the requested command into SSH_ORIGINAL_COMMAND; it is compared, never executed.
# Allowed: list the finished archives, send one of them, write the time of a full pull.
# So this key gives no shell, no other files and no changes to the archives.
set -euo pipefail
dir=${BACKUP_DIR:-/var/lib/synyp/backup}
request=${SSH_ORIGINAL_COMMAND:-}
name='synyp-[A-Za-z0-9][A-Za-z0-9.-]*\.(dump|tar)\.gpg(\.sha256)?'
refuse() { echo "synyp-backup-gate: refused" >&2; exit 126; }
case "$request" in
  list)
    # .sha256 is written last (create.sh): an archive without it is not finished yet.
    cd "$dir"
    for file in synyp-*.gpg.sha256; do [[ ! -f "$file" ]] || printf '%s\n' "$file"; done
    ;;
  mark)
    cd "$dir"
    date -u +%Y-%m-%dT%H:%M:%SZ >offsite-last-success.tmp
    mv -f offsite-last-success.tmp offsite-last-success
    ;;
  "scp -f $dir/"*)
    file=${request#"scp -f $dir/"}
    [[ "$file" =~ ^$name$ && -f "$dir/$file" && ! -L "$dir/$file" ]] || refuse
    exec scp -f "$dir/$file"
    ;;
  *) refuse ;;
esac

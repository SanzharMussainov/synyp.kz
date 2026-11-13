#!/usr/bin/env bash
# Restore teacher photos only into a new or empty directory; never overwrite.
# Usage: restore-avatars.sh <synyp-avatars-…tar.gpg> <target directory>
# Restore the database archive of the same backup run with restore.sh: both were taken
# under one lock and only match each other.
set -euo pipefail
umask 077
archive=$(realpath -- "${1:?encrypted photo archive}")
target=$(realpath -m -- "${2:?new or empty target directory}")
base=$(basename -- "$archive")
[[ "$base" =~ ^synyp-avatars-[a-zA-Z0-9.-]+\.tar\.gpg$ ]] || exit 2
if [[ -e "$target" ]]; then
  [[ -d "$target" && -z "$(ls -A -- "$target")" ]] || exit 2
fi
cd "$(dirname -- "$archive")"
expected=$(cut -d' ' -f1 "$base.sha256")
[[ "$expected" =~ ^[a-f0-9]{64}$ ]]
printf '%s  %s\n' "$expected" "$base" | sha256sum --check --status
# Validate the complete encrypted stream before writing any file.
gpg --batch --decrypt "$archive" >/dev/null
mkdir -p -m 700 -- "$target"
gpg --batch --decrypt "$archive" | tar --extract --file=- --directory="$target" --no-same-owner --no-overwrite-dir

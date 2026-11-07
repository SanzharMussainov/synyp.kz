#!/usr/bin/env bash
set -euo pipefail
cd /opt/synyp
archive=$(docker compose --env-file /etc/synyp/compose.env -f compose.production.yaml run --rm -T backup)
exec bash ops/backup/offsite.sh "$archive"


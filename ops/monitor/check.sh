#!/usr/bin/env bash
# Health of a production host (compose.production.yaml in /opt/synyp). Run by
# synyp-monitor.timer every 5 minutes. Prints one line per failed check to the journal
# and exits 1; with MONITOR_ALERT_COMMAND set (in /etc/synyp/monitor.env) the same lines
# are piped to that command, e.g. a mail or messenger script approved by the operator.
# Reads only: container health, the public health endpoint, the certificate, disk usage
# and the age of the newest backups. Prints no secrets and no personal data.
set -uo pipefail
: "${SYNYP_DOMAIN:?Set SYNYP_DOMAIN}"
BACKUP_DIR=${BACKUP_DIR:-/var/lib/synyp/backup}
COMPOSE_ENV=${COMPOSE_ENV:-/etc/synyp/compose.env}
cd /opt/synyp || exit 2
failures=()
fail() { failures+=("$1"); }

for service in db app proxy; do
  health=$(docker compose --env-file "$COMPOSE_ENV" -f compose.production.yaml ps --format '{{.Health}}' "$service" 2>/dev/null | head -1)
  [[ "$health" == healthy ]] || fail "service $service: ${health:-not running}"
done

if body=$(curl --fail --silent --show-error --max-time 10 "https://$SYNYP_DOMAIN/api/health" 2>/dev/null); then
  [[ "$body" == *'"ready":true'* ]] || fail "health endpoint is not ready"
else
  fail "health endpoint https://$SYNYP_DOMAIN/api/health unavailable"
fi

expiry=$(openssl s_client -servername "$SYNYP_DOMAIN" -connect "$SYNYP_DOMAIN:443" </dev/null 2>/dev/null |
  openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
if [[ -n "$expiry" ]]; then
  days=$(( ($(date -d "$expiry" +%s) - $(date +%s)) / 86400 ))
  (( days >= 14 )) || fail "TLS certificate expires in $days days"
else
  fail "TLS certificate could not be read"
fi

for path in / /var/lib/docker "$BACKUP_DIR"; do
  [[ -d "$path" ]] || continue # a missing backup directory fails the age check below
  used=$(df --output=pcent "$path" 2>/dev/null | tail -1 | tr -dc 0-9)
  [[ -n "$used" ]] && (( used < 85 )) || fail "disk $path: ${used:-unknown}% used"
done

# A daily backup writes a database archive and a photo archive (ops/backup/create.sh).
for pattern in 'synyp-[0-9]*.dump.gpg' 'synyp-avatars-*.tar.gpg'; do
  [[ -n "$(find "$BACKUP_DIR" -maxdepth 1 -name "$pattern" -mmin -1560 -print -quit 2>/dev/null)" ]] ||
    fail "no $pattern in $BACKUP_DIR from the last 26 hours"
done

if (( ${#failures[@]} )); then
  printf 'synyp monitor: %s\n' "${failures[@]}" >&2
  if [[ -n "${MONITOR_ALERT_COMMAND:-}" ]]; then
    printf '%s\n' "${failures[@]}" | bash -c "$MONITOR_ALERT_COMMAND" || echo "synyp monitor: alert command failed" >&2
  fi
  exit 1
fi
echo "synyp monitor: all checks passed"

#!/usr/bin/env bash
# Health of a production host (compose.production.yaml in /opt/synyp). Run by
# synyp-monitor.timer every 5 minutes. Prints one line per failed check to the journal
# and exits 1. With MONITOR_ALERT_COMMAND set (in /etc/synyp/monitor.env) the result goes
# to ops/monitor/notify.sh, which sends a message only when the set of failures appears or
# changes, repeats it every MONITOR_REPEAT_HOURS and reports the recovery.
# Reads only: container health, the public health endpoint, the certificate, disk usage,
# average processor load, the firewall rule of the app, failed synyp-* systemd units,
# stopped or disabled synyp timers, the age of the newest backups and of the last confirmed
# transfer to the second storage. Prints no secrets and no personal data.
set -uo pipefail
# systemd exports all of monitor.env; the alert scripts read their secrets from the file
# themselves, so docker, curl and openssl below do not need them in their environment.
unset TELEGRAM_BOT_TOKEN TELEGRAM_CHAT_ID TELEGRAM_API_URL MONITOR_MAIL_TO
: "${SYNYP_DOMAIN:?Set SYNYP_DOMAIN}"
BACKUP_DIR=${BACKUP_DIR:-/var/lib/synyp/backup}
COMPOSE_ENV=${COMPOSE_ENV:-/etc/synyp/compose.env}
cd "${SYNYP_ROOT:-/opt/synyp}" || exit 2
failures=()
# fail <key> <text>: the key names the check and stays the same while the problem lasts
# (the text may change, e.g. the disk percentage); notify.sh compares keys only.
fail() { failures+=("$1"$'\t'"$2"); }

# docker and openssl get a time limit: a hung Docker daemon or TLS handshake would otherwise
# keep the oneshot unit running forever, and the timer would never start it again.
for service in db app proxy; do
  health=$(timeout 30 docker compose --env-file "$COMPOSE_ENV" -f compose.production.yaml ps --format '{{.Health}}' "$service" 2>/dev/null | head -1)
  [[ "$health" == healthy ]] || fail "service:$service" "service $service: ${health:-not running}"
done

if body=$(curl --fail --silent --show-error --max-time 10 "https://$SYNYP_DOMAIN/api/health" 2>/dev/null); then
  [[ "$body" == *'"ready":true'* ]] || fail health "health endpoint is not ready"
else
  fail health "health endpoint https://$SYNYP_DOMAIN/api/health unavailable"
fi

expiry=$(timeout 30 openssl s_client -servername "$SYNYP_DOMAIN" -connect "$SYNYP_DOMAIN:443" </dev/null 2>/dev/null |
  openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
if [[ -n "$expiry" ]]; then
  days=$(( ($(date -d "$expiry" +%s) - $(date +%s)) / 86400 ))
  (( days >= 14 )) || fail tls "TLS certificate expires in $days days"
else
  fail tls "TLS certificate could not be read"
fi

for path in / /var/lib/docker "$BACKUP_DIR"; do
  [[ -d "$path" ]] || continue # a missing backup directory fails the age check below
  used=$(df --output=pcent "$path" 2>/dev/null | tail -1 | tr -dc 0-9)
  [[ -n "$used" ]] && (( used < 85 )) || fail "disk:$path" "disk $path: ${used:-unknown}% used"
done

# Processor: average use since a sample 25-50 minutes ago. The site needs a few percent; a
# long high load means a miner or a runaway process. Counters restart with the server.
cpu_limit=${MONITOR_CPU_LIMIT:-60}
[[ "$cpu_limit" =~ ^[1-9][0-9]?$ ]] || cpu_limit=60
cpu_file="${MONITOR_STATE_DIR:-/var/lib/synyp/monitor}/cpu"
printf -v now '%(%s)T' -1
mkdir -p -m 700 "$(dirname "$cpu_file")" 2>/dev/null
if [[ -d "$(dirname "$cpu_file")" ]] &&
  read -r busy total < <(awk '/^cpu /{idle=$5+$6+$9; all=$2+$3+$4+$5+$6+$7+$8+$9; printf "%.0f %.0f\n", all-idle, all}' "${MONITOR_PROC_STAT:-/proc/stat}" 2>/dev/null); then
  samples=() base=
  if [[ -f "$cpu_file" ]]; then
    while read -r at was_busy was_total; do
      [[ "$at" =~ ^[0-9]+$ && "$was_busy" =~ ^[0-9]+$ && "$was_total" =~ ^[0-9]+$ ]] || continue
      (( now - at <= 3000 && was_total < total && was_busy <= busy )) || continue
      samples+=("$at $was_busy $was_total")
      (( now - at < 1500 )) || base="$was_busy $was_total"
    done <"$cpu_file"
  fi
  samples+=("$now $busy $total")
  printf '%s\n' "${samples[@]}" >"$cpu_file.tmp" && mv -f "$cpu_file.tmp" "$cpu_file"
  if [[ -n "$base" ]]; then
    read -r was_busy was_total <<<"$base"
    used=$(( (busy - was_busy) * 100 / (total - was_total) ))
    (( used < cpu_limit )) || fail cpu "processor is $used% busy on average for the last half hour (sudo docker stats; ps aux --sort=-%cpu)"
  fi
else
  fail cpu "processor load could not be measured"
fi

# ops/firewall/egress.sh: the app container may connect only to the SMTP server.
iptables -w 10 -C DOCKER-USER -i synyp-mail -j SYNYP-EGRESS 2>/dev/null ||
  fail egress "outgoing connections of the app are not limited (sudo systemctl start synyp-egress.service)"

# A oneshot unit stays "failed" until its next successful run: a failed nightly backup,
# mail queue, reminder or cleanup is reported until it works again. The monitor itself is
# skipped: it exits 1 whenever a check fails.
if command -v systemctl >/dev/null; then
  while read -r unit _; do
    [[ -n "$unit" && "$unit" != synyp-monitor.service ]] || continue
    fail "unit:$unit" "systemd unit $unit failed (journalctl -u $unit)"
  done < <(systemctl list-units --failed --plain --no-legend --no-pager 'synyp-*' 2>/dev/null)
  # A stopped timer fails silently: its job never runs, so it never shows up as failed
  # above. Only the state "enabled" survives a reboot: a disabled timer, or one enabled
  # with --runtime, runs now but not after a reboot (is-enabled --quiet accepts both
  # enabled states, so the state text is compared), and a masked one cannot be started.
  # MONITOR_TIMERS names the timers that must be active and enabled (add
  # synyp-reminders.timer when the review reminders are switched on). read -a splits it
  # without glob expansion, and the name check refuses patterns: systemctl is-active would
  # accept "synyp-*.timer" when any one matching timer is active.
  read -r -a timers <<<"${MONITOR_TIMERS:-synyp-backup.timer synyp-egress.timer synyp-mail.timer synyp-retention.timer}"
  for timer in "${timers[@]}"; do
    if [[ ! "$timer" =~ ^synyp-[a-z0-9-]+\.timer$ ]]; then
      fail "timer:$timer" "MONITOR_TIMERS: $timer is not a synyp-*.timer unit"
      continue
    fi
    state=$(systemctl is-enabled "$timer" 2>/dev/null)
    if [[ "$state" == masked* ]]; then
      fail "timer:$timer" "systemd timer $timer is masked (sudo systemctl unmask $timer, then sudo systemctl enable --now $timer)"
    elif ! systemctl is-active --quiet "$timer" 2>/dev/null; then
      fail "timer:$timer" "systemd timer $timer is not active, is-enabled: ${state:-unknown} (sudo systemctl enable --now $timer)"
    elif [[ "$state" != enabled ]]; then
      fail "timer-enabled:$timer" "systemd timer $timer will not start after a reboot, is-enabled: ${state:-unknown} (sudo systemctl enable $timer)"
    fi
  done
else
  fail systemd "systemctl is not available"
fi

# A daily backup writes a database archive and a photo archive (ops/backup/create.sh).
for pattern in 'synyp-[0-9]*.dump.gpg' 'synyp-avatars-*.tar.gpg'; do
  [[ -n "$(find "$BACKUP_DIR" -maxdepth 1 -name "$pattern" -mmin -1560 -print -quit 2>/dev/null)" ]] ||
    fail "backup:$pattern" "no $pattern in $BACKUP_DIR from the last 26 hours"
done

# ops/backup/scheduled.sh touches this file after both archives of a run were copied to
# the second storage and their checksums verified there.
offsite="$BACKUP_DIR/offsite-last-success"
# A computer that collects the archives (BACKUP_PULL) is not always on: allow more hours.
offsite_hours=${MONITOR_OFFSITE_HOURS:-26}
[[ "$offsite_hours" =~ ^[1-9][0-9]{0,3}$ ]] || offsite_hours=26
[[ -n "$(find "$offsite" -maxdepth 0 -type f -mmin -$((offsite_hours * 60)) -print 2>/dev/null)" ]] ||
  fail offsite "no transfer to the second storage confirmed in the last $offsite_hours hours ($offsite)"

if (( ${#failures[@]} )); then
  printf 'synyp monitor: %s\n' "${failures[@]#*$'\t'}" >&2
else
  echo "synyp monitor: all checks passed"
fi
if [[ -n "${MONITOR_ALERT_COMMAND:-}" ]]; then
  printf '%s\n' "${failures[@]}" | bash ops/monitor/notify.sh
  case $? in
    0) ;;
    3) echo "synyp monitor: alert delivered, but its state was not saved: it will repeat on every run" >&2 ;;
    *) echo "synyp monitor: alert not delivered, retrying on the next run" >&2 ;;
  esac
fi
(( ${#failures[@]} == 0 ))

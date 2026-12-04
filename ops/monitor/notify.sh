#!/usr/bin/env bash
# Alerts without spam, called by ops/monitor/check.sh. Reads the failed checks on stdin,
# one per line as "<key><TAB><text>" (no lines: every check passed), compares their keys
# with the previous run and sends a message only when:
#   - failures appeared or their set of keys changed;
#   - the same set still fails MONITOR_REPEAT_HOURS (default 6; 0 = never) after the last
#     message;
#   - every check passes again after an alert ("восстановлено").
# The message goes to MONITOR_ALERT_COMMAND on stdin, its first line is the title. If that
# command fails, MONITOR_ALERT_FALLBACK_COMMAND gets the same message. The state
# (MONITOR_STATE_DIR, default /var/lib/synyp/monitor) changes only after a delivered
# message, so an undelivered one is retried on the next run.
set -uo pipefail
[[ -n "${MONITOR_ALERT_COMMAND:-}" ]] || exit 0
state_dir=${MONITOR_STATE_DIR:-/var/lib/synyp/monitor}
state="$state_dir/state"
repeat_hours=${MONITOR_REPEAT_HOURS:-6}
[[ "$repeat_hours" =~ ^[0-9]+$ ]] || { echo "synyp monitor: MONITOR_REPEAT_HOURS must be a whole number" >&2; exit 2; }
site=${SYNYP_DOMAIN:-synyp}
printf -v now '%(%s)T' -1

current=()
mapfile -t current < <(grep -v '^[[:space:]]*$' | LC_ALL=C sort -t $'\t' -k1,1 -u)
sent=0
previous=()
if [[ -f "$state" ]]; then
  { IFS= read -r header; mapfile -t previous; } <"$state"
  [[ "$header" =~ ^sent=([0-9]+)$ ]] && sent=${BASH_REMATCH[1]}
fi

keys() { local line; for line in "$@"; do printf '%s\n' "${line%%$'\t'*}"; done; }
texts() { local line; for line in "$@"; do printf -- '- %s\n' "${line#*$'\t'}"; done; }
current_keys=$(keys "${current[@]}")
previous_keys=$(keys "${previous[@]}")

if (( ${#current[@]} == 0 )); then
  (( ${#previous[@]} )) || exit 0
  title="Synyp $site: восстановлено"
  body="Все проверки снова проходят. Были ошибки:"$'\n'"$(texts "${previous[@]}")"
elif [[ "$current_keys" != "$previous_keys" ]]; then
  if (( ${#previous[@]} )); then title="Synyp $site: ошибки изменились"; else title="Synyp $site: ошибка"; fi
  body="Сейчас не проходит:"$'\n'"$(texts "${current[@]}")"
  resolved=()
  for line in "${previous[@]}"; do
    grep -qxF -- "${line%%$'\t'*}" <<<"$current_keys" || resolved+=("$line")
  done
  (( ${#resolved[@]} == 0 )) || body+=$'\n'"Исправлено:"$'\n'"$(texts "${resolved[@]}")"
elif (( repeat_hours > 0 && now - sent >= repeat_hours * 3600 )); then
  title="Synyp $site: ошибка не исправлена"
  body="Всё ещё не проходит:"$'\n'"$(texts "${current[@]}")"
else
  exit 0
fi
stamp=$(TZ=Asia/Almaty date '+%d.%m.%Y %H:%M')
message="$title"$'\n'"$body"$'\n'"Время: $stamp (Алматы). Подробности на сервере: journalctl -u synyp-monitor.service -n 50"

deliver() { [[ -n "$1" ]] && printf '%s\n' "$message" | bash -c "$1"; }
if ! deliver "$MONITOR_ALERT_COMMAND"; then
  echo "synyp monitor: MONITOR_ALERT_COMMAND failed" >&2
  if deliver "${MONITOR_ALERT_FALLBACK_COMMAND:-}"; then
    echo "synyp monitor: delivered by MONITOR_ALERT_FALLBACK_COMMAND" >&2
  else
    exit 1
  fi
fi

mkdir -p -m 700 "$state_dir" || exit 1
if (( ${#current[@]} )); then
  tmp=$(mktemp "$state_dir/.state.XXXXXX") || exit 1
  { printf 'sent=%s\n' "$now"; printf '%s\n' "${current[@]}"; } >"$tmp" && mv -f "$tmp" "$state"
else
  rm -f "$state"
fi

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
# A new failure is reported once it lasted MONITOR_CONFIRM_RUNS runs in a row (default 2,
# 1 = at once): a restart of the app during a deploy or one slow answer of the health
# endpoint would otherwise give an "ошибка" and a "восстановлено" five minutes later.
# Exit codes: 0 nothing to send or sent; 1 not delivered; 2 bad settings; 3 delivered, but
# the state could not be saved (the same message will repeat on every run).
set -uo pipefail
[[ -n "${MONITOR_ALERT_COMMAND:-}" ]] || exit 0
state_dir=${MONITOR_STATE_DIR:-/var/lib/synyp/monitor}
state="$state_dir/state"
repeat_hours=${MONITOR_REPEAT_HOURS:-6}
[[ "$repeat_hours" =~ ^[0-9]+$ ]] || { echo "synyp monitor: MONITOR_REPEAT_HOURS must be a whole number" >&2; exit 2; }
confirm_runs=${MONITOR_CONFIRM_RUNS:-2}
[[ "$confirm_runs" =~ ^[1-9][0-9]*$ ]] || { echo "synyp monitor: MONITOR_CONFIRM_RUNS must be a whole number from 1" >&2; exit 2; }
pending="$state_dir/pending"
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
previous_keys=$(keys "${previous[@]}")

# How many runs in a row each failure has lasted ("<key><TAB><runs>" per line in $pending).
# A failure that is already part of the reported set stays in it; a new one joins after
# MONITOR_CONFIRM_RUNS runs. A clean run forgets the count.
declare -A lasted=()
if [[ -f "$pending" ]]; then
  while IFS=$'\t' read -r key runs; do
    [[ -n "$key" && "$runs" =~ ^[0-9]+$ ]] && lasted[$key]=$runs
  done <"$pending"
fi
seen=("${current[@]}")
current=()
counts=()
for line in "${seen[@]}"; do
  key=${line%%$'\t'*}
  runs=$(( ${lasted[$key]:-0} + 1 ))
  counts+=("$key"$'\t'"$runs")
  if (( runs >= confirm_runs )) || grep -qxF -- "$key" <<<"$previous_keys"; then current+=("$line"); fi
done
if mkdir -p -m 700 "$state_dir" 2>/dev/null; then
  if (( ${#counts[@]} )); then
    printf '%s\n' "${counts[@]}" >"$pending.tmp" 2>/dev/null && mv -f "$pending.tmp" "$pending"
  else
    rm -f "$pending"
  fi
fi
current_keys=$(keys "${current[@]}")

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

# The place for the state is prepared before sending: if it cannot be written (full or
# read-only disk), the message says so instead of silently repeating every five minutes.
tmp=""
if ! { mkdir -p -m 700 "$state_dir" && tmp=$(mktemp "$state_dir/.state.XXXXXX"); } 2>/dev/null; then
  tmp=""
  message+=$'\n'"Состояние мониторинга не записывается ($state_dir): это сообщение будет приходить при каждой проверке, пока запись не заработает."
fi

deliver() { [[ -n "$1" ]] && printf '%s\n' "$message" | bash -c "$1"; }
if ! deliver "$MONITOR_ALERT_COMMAND"; then
  echo "synyp monitor: MONITOR_ALERT_COMMAND failed" >&2
  if deliver "${MONITOR_ALERT_FALLBACK_COMMAND:-}"; then
    echo "synyp monitor: delivered by MONITOR_ALERT_FALLBACK_COMMAND" >&2
  else
    [[ -z "$tmp" ]] || rm -f "$tmp"
    exit 1
  fi
fi

[[ -n "$tmp" ]] || exit 3
if (( ${#current[@]} )); then
  { printf 'sent=%s\n' "$now"; printf '%s\n' "${current[@]}"; } >"$tmp" && mv -f "$tmp" "$state" || { rm -f "$tmp"; exit 3; }
else
  rm -f "$tmp" "$state"
  [[ ! -e "$state" ]] || exit 3
fi

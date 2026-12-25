#!/usr/bin/env bash
# Self-test of ops/monitor, ops/firewall and ops/backup/pull-gate.sh without network, systemd or Docker: fake curl, docker, openssl,
# df, systemctl and (where chmod has no effect, e.g. Git Bash on NTFS) stat come first in
# PATH. Nothing is sent anywhere. Run from any directory, in Git Bash or on Linux:
#   bash ops/monitor/selftest.sh
set -uo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export T="$work"
mkdir -p "$work/bin" "$work/backup" "$work/state"
tab=$'\t'
passed=0
failed=0
check() { # check <name> <command...>
  local name=$1
  shift
  if "$@"; then passed=$((passed + 1)); else failed=$((failed + 1)); echo "FAIL: $name" >&2; fi
}
has() { [[ -f "$1" ]] && grep -qF -- "$2" "$1"; }
lacks() { [[ ! -f "$1" ]] || ! grep -qF -- "$2" "$1"; }
first_line() { [[ -f "$1" && "$(head -1 "$1")" == "$2" ]]; }
absent() { local file; for file; do [[ ! -e "$file" ]] || return 1; done; }
exited() { [[ $status -eq $1 ]] && absent "${@:2}"; } # status of the previous run
status=0
crlf_line() { [[ -f "$1" && "$(<"$1")" == *"$2"$'\r\n'* ]]; } # grep in Git Bash drops CR

for script in "$here"/*.sh "$root/ops/backup/scheduled.sh" "$root/ops/backup/pull-gate.sh" "$root/ops/firewall/egress.sh"; do
  check "bash -n $(basename "$script")" bash -n "$script"
done

# --- fakes -------------------------------------------------------------------------------
cat >"$work/bin/curl" <<'EOF'
#!/usr/bin/env bash
for arg in "$@"; do
  ready='{"ready":true}'
  if [[ "$arg" == */api/health ]]; then printf '%s' "${FAKE_HEALTH:-$ready}"; exit 0; fi
done
printf '%s\n' "$@" >"$T/curl.args"
cat >"$T/curl.config"
upload=$(sed -n 's/^upload-file = "\(.*\)"$/\1/p' "$T/curl.config")
[[ -z "$upload" ]] || cp "$upload" "$T/curl.upload"
if [[ -n "${FAKE_CURL_FAIL:-}" ]]; then echo "curl: (22) failed near $FAKE_CURL_FAIL" >&2; exit 22; fi
printf '%s' "${FAKE_CURL_OUT:-}"
EOF
cat >"$work/bin/docker" <<'EOF'
#!/usr/bin/env bash
echo healthy
EOF
cat >"$work/bin/openssl" <<'EOF'
#!/usr/bin/env bash
if [[ "$1" == x509 ]]; then cat >/dev/null; echo "notAfter=$(date -u -d '+60 days' '+%b %d %H:%M:%S %Y GMT')"; fi
EOF
cat >"$work/bin/df" <<'EOF'
#!/usr/bin/env bash
printf 'Use%%\n %s%%\n' "${FAKE_DISK:-40}"
EOF
cat >"$work/bin/iptables" <<'EOF'
#!/usr/bin/env bash
# FAKE_NO_EGRESS: the rule is missing. FAKE_NEW_CHAIN: the chains do not exist yet.
echo "$*" >>"$T/iptables.log"
case " $* " in
  *" -C "*) [[ -z "${FAKE_NO_EGRESS:-}" ]] ;;
  *" -N "*) [[ -n "${FAKE_NEW_CHAIN:-}" ]] ;;
esac
EOF
cat >"$work/bin/iptables-restore" <<'EOF'
#!/usr/bin/env bash
cat >"$T/iptables.rules"
EOF
cat >"$work/bin/getent" <<'EOF'
#!/usr/bin/env bash
[[ -z "${FAKE_NO_DNS:-}" ]] || exit 2
printf '192.0.2.10 STREAM smtp\n192.0.2.10 DGRAM\n'
EOF
cat >"$work/bin/systemctl" <<'EOF'
#!/usr/bin/env bash
# FAKE_INACTIVE / FAKE_DISABLED: space-separated units that are stopped / disabled.
# FAKE_STATE: unit=state pairs for is-enabled, e.g. synyp-mail.timer=masked. Like
# systemctl, is-enabled prints the state (not with --quiet) and exits 0 for the states
# it counts as enabled.
unit=${*: -1}
case "$1" in
  is-active) [[ " ${FAKE_INACTIVE:-} " != *" $unit "* ]]; exit ;;
  is-enabled)
    state=enabled
    [[ " ${FAKE_DISABLED:-} " == *" $unit "* ]] && state=disabled
    for pair in ${FAKE_STATE:-}; do [[ "${pair%%=*}" == "$unit" ]] && state=${pair#*=}; done
    [[ " $* " == *" --quiet "* ]] || echo "$state"
    case "$state" in enabled | enabled-runtime | static | indirect | generated | alias | transient) exit 0 ;; esac
    exit 1
    ;;
esac
cat "$T/failed-units" 2>/dev/null
exit 0
EOF
touch "$work/probe" && chmod 600 "$work/probe"
if [[ "$(stat -c %a "$work/probe")" != 600 ]]; then
  cat >"$work/bin/stat" <<'EOF'
#!/usr/bin/env bash
printf '%s %s\n' "${FAKE_MODE:-600}" "$EUID"
EOF
  set_mode() { export FAKE_MODE=$1; }
else
  set_mode() { chmod "$1" "$work/monitor.env" "$work/app.env"; }
fi
chmod +x "$work/bin/"*
export PATH="$work/bin:$PATH"

# --- notify.sh: alert, silence, reminder, change, recovery, fallback ----------------------
export SYNYP_DOMAIN=example.test MONITOR_STATE_DIR="$work/state" MONITOR_REPEAT_HOURS=6
# The cases below alert at once; the default of two runs in a row has its own cases.
export MONITOR_CONFIRM_RUNS=1
export MONITOR_ALERT_COMMAND='cat >"$T/msg"; exit "${PRIMARY_EXIT:-0}"'
export MONITOR_ALERT_FALLBACK_COMMAND='cat >"$T/fallback"; exit "${FALLBACK_EXIT:-0}"'
state="$work/state/state"
notify() { rm -f "$work/msg" "$work/fallback"; printf '%b' "$1" | bash "$here/notify.sh"; }
disk90="disk:/${tab}disk /: 90% used\n"
disk91="disk:/${tab}disk /: 91% used\n"
tls="tls${tab}TLS certificate expires in 5 days\n"

notify ''
check "all passed, no state: silent" absent "$work/msg" "$state"
notify "$disk90"
check "new failure: alert" first_line "$work/msg" "Synyp example.test: ошибка"
check "alert lists the failure" has "$work/msg" "- disk /: 90% used"
check "alert saves the state" has "$state" "disk:/"
notify "$disk90"
check "same failure: silent" test ! -e "$work/msg"
notify "$disk91"
check "same key, new text: silent" test ! -e "$work/msg"
sed -i 's/^sent=.*/sent=1/' "$state"
MONITOR_REPEAT_HOURS=0 notify "$disk91"
check "repeat 0: never repeated" test ! -e "$work/msg"
notify "$disk91"
check "after repeat hours: reminder" first_line "$work/msg" "Synyp example.test: ошибка не исправлена"
check "reminder has the current text" has "$work/msg" "91% used"
notify "$disk91"
check "reminder sent: silent again" test ! -e "$work/msg"
notify "$disk91$tls"
check "second failure: changed" first_line "$work/msg" "Synyp example.test: ошибки изменились"
check "changed lists both" has "$work/msg" "TLS certificate expires in 5 days"
notify "$tls"
check "one fixed: changed" first_line "$work/msg" "Synyp example.test: ошибки изменились"
check "fixed one is listed" has "$work/msg" "Исправлено:"
PRIMARY_EXIT=1 notify ''
check "primary fails: fallback delivers recovery" first_line "$work/fallback" "Synyp example.test: восстановлено"
check "recovery clears the state" test ! -e "$state"
PRIMARY_EXIT=1 FALLBACK_EXIT=1 notify "$tls" 2>/dev/null
check "nothing delivered: exit 1" test $? -eq 1
check "nothing delivered: no state" test ! -e "$state"
notify "$tls"
check "retried on the next run" first_line "$work/msg" "Synyp example.test: ошибка"
notify ''
check "recovery" first_line "$work/msg" "Synyp example.test: восстановлено"
check "recovery lists the old failure" has "$work/msg" "TLS certificate"
notify ''
check "recovered: silent" test ! -e "$work/msg"
MONITOR_ALERT_COMMAND='' notify "$tls"
check "no alert command: nothing" absent "$work/msg" "$state"
MONITOR_REPEAT_HOURS=abc notify "$tls" 2>/dev/null
check "bad MONITOR_REPEAT_HOURS: exit 2" test $? -eq 2

# A new failure is reported after MONITOR_CONFIRM_RUNS runs in a row (default 2).
rm -rf "$work/state"
MONITOR_CONFIRM_RUNS=2 notify "$tls"
check "confirm 2, first failing run: silent" absent "$work/msg" "$state"
MONITOR_CONFIRM_RUNS=2 notify ''
check "confirm 2, one-run blip: nothing sent" absent "$work/msg" "$state"
MONITOR_CONFIRM_RUNS=2 notify "$tls"
check "confirm 2, counted anew after a clean run" test ! -e "$work/msg"
MONITOR_CONFIRM_RUNS=2 notify "$tls"
check "confirm 2, second run in a row: alert" first_line "$work/msg" "Synyp example.test: ошибка"
MONITOR_CONFIRM_RUNS=2 notify "$tls$disk90"
check "confirm 2, new failure next to a known one: waits" test ! -e "$work/msg"
MONITOR_CONFIRM_RUNS=2 notify "$tls$disk90"
check "confirm 2, new failure confirmed: changed" first_line "$work/msg" "Synyp example.test: ошибки изменились"
MONITOR_CONFIRM_RUNS=2 notify ''
check "confirm 2, recovery is immediate" first_line "$work/msg" "Synyp example.test: восстановлено"
MONITOR_CONFIRM_RUNS=0 notify "$tls" 2>/dev/null
check "bad MONITOR_CONFIRM_RUNS: exit 2" test $? -eq 2

# The state cannot be written (a file stands where the directory should be): the message is
# still delivered, says so, and the exit code is 3.
rm -rf "$work/state"
: >"$work/state"
notify "$tls"
check "state not writable: exit 3" test $? -eq 3
check "state not writable: still delivered" first_line "$work/msg" "Synyp example.test: ошибка"
check "state not writable: the message says so" has "$work/msg" "Состояние мониторинга не записывается"
rm -f "$work/state"

# --- alert-telegram.sh -------------------------------------------------------------------
token='123456:TEST-token_abc'
printf 'TELEGRAM_BOT_TOKEN=%s\r\nTELEGRAM_CHAT_ID="-1001234"\r\n' "$token" >"$work/monitor.env"
printf 'SMTP_MODE=disabled\n' >"$work/app.env"
set_mode 600
export MONITOR_ENV_FILE="$work/monitor.env"
telegram() { rm -f "$work/curl."*; printf '%b' "$1" | bash "$here/alert-telegram.sh" 2>"$work/err"; }
telegram 'Synyp: test\nline "quoted" \\ back\n'
check "telegram: exit 0" test $? -eq 0
check "telegram: url with token in curl config" has "$work/curl.config" "url = \"https://api.telegram.org/bot$token/sendMessage\""
check "telegram: chat id in config" has "$work/curl.config" 'data-urlencode = "chat_id=-1001234"'
check "telegram: text escaped" has "$work/curl.config" 'text=Synyp: test\nline \"quoted\" \\ back\n"'
check "telegram: no token in arguments" lacks "$work/curl.args" "$token"
check "telegram: no chat id in arguments" lacks "$work/curl.args" "1001234"
FAKE_CURL_FAIL="bot$token" telegram 'x\n'
check "telegram: curl failure exits 1" test $? -eq 1
check "telegram: error masks token" lacks "$work/err" "$token"
check "telegram: error kept" has "$work/err" "<token>"
rm -f "$work/curl."*
FAKE_CURL_OUT='{"ok":true,"result":[{"message":{"chat":{"id":-1005,"type":"private"}}},{"message":{"chat":{"id":77}}}]}' \
  bash "$here/alert-telegram.sh" --chats >"$work/chats" </dev/null
check "telegram --chats: exit 0" test $? -eq 0
check "telegram --chats: getUpdates" has "$work/curl.config" "url = \"https://api.telegram.org/bot$token/getUpdates\""
check "telegram --chats: ids" test "$(tr '\n' ' ' <"$work/chats")" = "-1005 77 "
check "telegram --chats: no token in arguments" lacks "$work/curl.args" "$token"
set_mode 644
telegram 'x\n'; status=$?
check "telegram: open settings file refused" exited 2 "$work/curl.config"
set_mode 600
printf 'TELEGRAM_BOT_TOKEN=\nTELEGRAM_CHAT_ID=1\n' >"$work/monitor.env"
telegram 'x\n'; status=$?
check "telegram: empty token refused" exited 2 "$work/curl.config"
printf 'TELEGRAM_BOT_TOKEN=%s\nTELEGRAM_CHAT_ID=1\nTELEGRAM_API_URL=http://example.test\n' "$token" >"$work/monitor.env"
telegram 'x\n'; status=$?
check "telegram: plain http to another host refused" exited 2 "$work/curl.config"

# --- alert-mail.sh -----------------------------------------------------------------------
printf 'MONITOR_MAIL_TO=owner@example.test\nMONITOR_SMTP_ENV_FILE=%s\n' "$work/app.env" >"$work/monitor.env"
mail() { rm -f "$work/curl."*; printf '%b' "$1" | bash "$here/alert-mail.sh" 2>"$work/err"; }
mail 'x\n'; status=$?
check "mail: SMTP not approved refused" exited 2 "$work/curl.config"
password='p"ss\wd'
cat >"$work/app.env" <<EOF
SMTP_MODE=approved-tls
SMTP_PROVIDER_APPROVED=yes
SMTP_HOST=smtp.example.test
SMTP_PORT=465
SMTP_USER=robot@example.test
SMTP_PASSWORD=$password
SMTP_FROM=Synyp <noreply@example.test>
EOF
set_mode 600
mail 'Synyp example.test: ошибка\n- disk /: 90% used\n'
check "mail: exit 0" test $? -eq 0
check "mail: smtps on 465" has "$work/curl.config" 'url = "smtps://smtp.example.test:465"'
check "mail: credentials escaped in config" has "$work/curl.config" 'user = "robot@example.test:p\"ss\\wd"'
check "mail: envelope sender" has "$work/curl.config" 'mail-from = "noreply@example.test"'
check "mail: TLS required" has "$work/curl.config" "ssl-reqd"
check "mail: no password in arguments" lacks "$work/curl.args" "ss\\wd"
check "mail: encoded subject" has "$work/curl.upload" "Subject: =?UTF-8?B?$(printf 'Synyp example.test: ошибка' | base64 -w0)?="
check "mail: body" has "$work/curl.upload" "- disk /: 90% used"
check "mail: CRLF lines" crlf_line "$work/curl.upload" "To: owner@example.test"
check "mail: message file removed" test ! -e "$(sed -n 's/^upload-file = "\(.*\)"$/\1/p' "$work/curl.config")"
sed -i 's/^SMTP_PORT=465$/SMTP_PORT=587/' "$work/app.env"
FAKE_CURL_FAIL="$password" mail 'x\n'
check "mail: STARTTLS port uses smtp://" has "$work/curl.config" 'url = "smtp://smtp.example.test:587"'
check "mail: error masks password" lacks "$work/err" "$password"

# --- check.sh end to end -----------------------------------------------------------------
cpu_now() { echo "cpu $1 0 0 $2 0 0 0 0 0 0" >"$work/stat"; } # <busy> <idle> ticks
cpu_now 1000 9000
export MONITOR_PROC_STAT="$work/stat"
export SYNYP_ROOT="$root" BACKUP_DIR="$work/backup" MONITOR_STATE_DIR="$work/state"
rm -f "$state"
touch "$work/backup/synyp-20261204T020000Z.dump.gpg" "$work/backup/synyp-avatars-20261204T020000Z.tar.gpg" \
  "$work/backup/offsite-last-success"
run_check() { rm -f "$work/msg"; bash "$here/check.sh" >"$work/out" 2>&1; }
printf 'synyp-monitor.service loaded failed failed Synyp health checks\n' >"$work/failed-units"
run_check
check "check: all passed (monitor unit ignored)" test $? -eq 0
check "check: passed line" has "$work/out" "synyp monitor: all checks passed"
check "check: no alert when healthy" test ! -e "$work/msg"
printf 'synyp-backup.service loaded failed failed Synyp backup\n' >>"$work/failed-units"
run_check
check "check: failed unit exits 1" test $? -eq 1
check "check: failed unit alert" has "$work/msg" "systemd unit synyp-backup.service failed"
check "check: failed unit in journal" has "$work/out" "synyp monitor: systemd unit synyp-backup.service failed"
check "check: state keyed by unit" has "$state" "unit:synyp-backup.service$tab"
touch -d '2 days ago' "$work/backup/offsite-last-success"
FAKE_DISK=86 run_check
check "check: stale offsite copy reported" has "$work/msg" "no transfer to the second storage confirmed"
check "check: full disk reported" has "$work/msg" "disk /: 86% used"
MONITOR_OFFSITE_HOURS=72 FAKE_DISK=86 run_check
check "check: MONITOR_OFFSITE_HOURS allows an older copy" lacks "$work/out" "no transfer to the second storage"
MONITOR_OFFSITE_HOURS=0 FAKE_DISK=86 run_check
check "check: wrong MONITOR_OFFSITE_HOURS means 26" has "$work/out" "in the last 26 hours"
FAKE_DISK=87 run_check
check "check: same failures again: silent" test ! -e "$work/msg"
rm -f "$work/failed-units"
touch "$work/backup/offsite-last-success"
FAKE_HEALTH='{"ready":false}' run_check
check "check: health not ready reported" has "$work/msg" "health endpoint is not ready"
run_check
check "check: recovery after fixes" first_line "$work/msg" "Synyp example.test: восстановлено"

# Timers: a stopped or disabled one is reported, MONITOR_TIMERS replaces the list.
FAKE_INACTIVE=synyp-mail.timer run_check
check "check: stopped timer exits 1" test $? -eq 1
check "check: stopped timer alert" has "$work/msg" "systemd timer synyp-mail.timer is not active"
check "check: stopped timer in journal" has "$work/out" "synyp monitor: systemd timer synyp-mail.timer is not active"
check "check: state keyed by timer" has "$state" "timer:synyp-mail.timer$tab"
FAKE_DISABLED=synyp-retention.timer run_check
check "check: disabled timer reported" has "$work/msg" "systemd timer synyp-retention.timer will not start after a reboot"
check "check: restarted timer listed as fixed" has "$work/msg" "Исправлено:"
FAKE_DISABLED=synyp-retention.timer run_check
check "check: same timer problem: silent" test ! -e "$work/msg"
MONITOR_TIMERS='synyp-backup.timer synyp-reminders.timer' FAKE_INACTIVE='synyp-mail.timer synyp-reminders.timer' run_check
check "check: MONITOR_TIMERS adds a timer" has "$work/msg" "systemd timer synyp-reminders.timer is not active"
check "check: timer outside MONITOR_TIMERS ignored" lacks "$work/out" "synyp-mail.timer"
MONITOR_TIMERS='synyp-backup' run_check
check "check: MONITOR_TIMERS typo reported" has "$work/out" "MONITOR_TIMERS: synyp-backup is not a synyp-*.timer unit"
MONITOR_TIMERS='' FAKE_INACTIVE=synyp-backup.timer run_check
check "check: empty MONITOR_TIMERS is the default list" has "$work/out" "systemd timer synyp-backup.timer is not active"
FAKE_INACTIVE=synyp-mail.timer FAKE_DISABLED=synyp-mail.timer run_check
check "check: stopped timer shows its state" has "$work/out" "synyp-mail.timer is not active, is-enabled: disabled"
FAKE_STATE='synyp-retention.timer=enabled-runtime' run_check
check "check: enabled-runtime timer reported" has "$work/out" "synyp-retention.timer will not start after a reboot, is-enabled: enabled-runtime"
FAKE_STATE='synyp-mail.timer=masked' run_check
check "check: masked active timer reported" has "$work/out" "systemd timer synyp-mail.timer is masked (sudo systemctl unmask synyp-mail.timer"
FAKE_STATE='synyp-mail.timer=masked-runtime' FAKE_INACTIVE=synyp-mail.timer run_check
check "check: masked stopped timer: unmask first" has "$work/out" "synyp-mail.timer is masked"
FAKE_STATE='synyp-backup.timer=static' run_check
check "check: static timer reported" has "$work/out" "synyp-backup.timer will not start after a reboot, is-enabled: static"
# A pattern is refused before the shell or systemctl could match it against a real timer.
mkdir -p "$work/glob" && touch "$work/glob/synyp-mail.timer"
SYNYP_ROOT="$work/glob" MONITOR_ALERT_COMMAND='' MONITOR_TIMERS='synyp-*.timer' run_check
check "check: timer pattern refused" has "$work/out" "MONITOR_TIMERS: synyp-*.timer is not a synyp-*.timer unit"
check "check: timer pattern not expanded" lacks "$work/out" "synyp-mail.timer"
MONITOR_TIMERS='synyp-backup.time?' run_check
check "check: ? in a timer name refused" has "$work/out" "MONITOR_TIMERS: synyp-backup.time? is not a synyp-*.timer unit"
run_check
check "check: timers recovered" first_line "$work/msg" "Synyp example.test: восстановлено"

# Processor: the average over half an hour, not one busy moment.
cpu="$work/state/cpu"
now=$(date +%s)
echo "$((now - 1800)) 1000 10000" >"$cpu"
cpu_now 1900 9100
run_check
check "check: processor busy for half an hour" has "$work/msg" "processor is 90% busy on average"
echo "$((now - 1800)) 1000 10000" >"$cpu"
cpu_now 1100 9900
run_check
check "check: processor recovered" first_line "$work/msg" "Synyp example.test: восстановлено"
echo "$((now - 600)) 1000 10000" >"$cpu"
cpu_now 1900 9100
run_check
check "check: ten busy minutes are not reported" test $? -eq 0
check "check: processor samples are kept" test "$(wc -l <"$cpu")" -eq 2
echo "$((now - 1800)) 50000 90000" >"$cpu"
run_check
check "check: counters after a reboot start anew" test $? -eq 0
check "check: old samples dropped after a reboot" test "$(wc -l <"$cpu")" -eq 1
FAKE_NO_EGRESS=1 run_check
check "check: missing firewall rule reported" has "$work/msg" "outgoing connections of the app are not limited"
run_check
check "check: firewall rule back" first_line "$work/msg" "Synyp example.test: восстановлено"

# --- egress.sh ---------------------------------------------------------------------------
export APP_ENV_FILE="$work/app.env" EGRESS_CACHE="$work/egress-smtp"
rules="$work/iptables.rules"
egress() { rm -f "$rules" "$work/iptables.log"; bash "$root/ops/firewall/egress.sh" >"$work/out" 2>&1; }
FAKE_NEW_CHAIN=1 FAKE_NO_EGRESS=1 egress
check "egress: exit 0" test $? -eq 0
check "egress: closed before the address is known" has "$work/iptables.log" "-A SYNYP-EGRESS -j DROP"
check "egress: rule for the bridge of the app" has "$work/iptables.log" "-I DOCKER-USER 1 -i synyp-mail -j SYNYP-EGRESS"
check "egress: SMTP server allowed" has "$rules" "-A SYNYP-EGRESS -d 192.0.2.10/32 -p tcp -m tcp --dport 587 -j RETURN"
check "egress: one rule per address" test "$(grep -c RETURN "$rules")" -eq 1
check "egress: the rest is dropped last" test "$(tail -2 "$rules" | head -1)" = "-A SYNYP-EGRESS -j DROP"
egress
check "egress: existing rule is not added again" lacks "$work/iptables.log" "-I DOCKER-USER"
FAKE_NO_DNS=1 egress
check "egress: DNS down: last known address" has "$rules" "192.0.2.10/32"
rm -f "$EGRESS_CACHE"
FAKE_NO_DNS=1 egress; status=$?
check "egress: no address: exit 1, nothing opened" exited 1 "$rules"
sed -i 's/^SMTP_HOST=.*/SMTP_HOST=/' "$work/app.env"
egress; status=$?
check "egress: no SMTP host: exit 2, nothing opened" exited 2 "$rules"

# --- pull-gate.sh: what the backup key may do ---------------------------------------------
printf '#!/usr/bin/env bash\necho "sent $*"\n' >"$work/bin/scp" && chmod +x "$work/bin/scp"
archive=synyp-20261204T020000Z.dump.gpg
touch "$work/backup/$archive.sha256" "$work/backup/other.txt"
gate() { SSH_ORIGINAL_COMMAND=$1 bash "$root/ops/backup/pull-gate.sh" >"$work/out" 2>&1; }
gate list
check "gate: list shows finished archives only" test "$(<"$work/out")" = "$archive.sha256"
rm -f "$work/backup/offsite-last-success"
gate mark
check "gate: mark writes the time" test -s "$work/backup/offsite-last-success"
gate "scp -f $work/backup/$archive"
check "gate: archive is sent" test "$(<"$work/out")" = "sent -f $work/backup/$archive"
for request in "" "id" "list; id" "sudo -i" "internal-sftp" "scp -t $work/backup/$archive" \
  "scp -f $work/backup/other.txt" "scp -f $work/backup/offsite-last-success" "scp -f /etc/shadow" \
  "scp -f $work/backup/../backup/$archive" "scp -f $work/backup/$archive /etc/shadow" \
  "scp -f $work/backup/$archive;id" "scp -r -f $work/backup"; do
  gate "$request"
  check "gate: refused: ${request:-no command}" test $? -eq 126
done

echo "ops/monitor selftest: $passed passed, $failed failed"
(( failed == 0 ))

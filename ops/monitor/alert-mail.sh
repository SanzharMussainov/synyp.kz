#!/usr/bin/env bash
# Sends the text from stdin as an email through the site's SMTP provider, with curl only.
# Meant as MONITOR_ALERT_FALLBACK_COMMAND (or MONITOR_ALERT_COMMAND) in notify.sh.
# The recipient is MONITOR_MAIL_TO in the private settings file (MONITOR_ENV_FILE, default
# /etc/synyp/monitor.env). SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and SMTP_FROM are
# read, without executing the file, from MONITOR_SMTP_ENV_FILE (default /etc/synyp/app.env)
# and only when it allows real mail (SMTP_MODE=approved-tls, SMTP_PROVIDER_APPROVED=yes).
# Credentials reach curl in a config on its stdin; errors are printed with them masked.
set +x
set -euo pipefail
# shellcheck source=ops/monitor/settings.sh
source "$(dirname "${BASH_SOURCE[0]}")/settings.sh"
settings=${MONITOR_ENV_FILE:-/etc/synyp/monitor.env}
private_file "$settings" alert-mail || exit 2
to=$(setting MONITOR_MAIL_TO "$settings")
smtp_file=$(setting MONITOR_SMTP_ENV_FILE "$settings")
smtp_file=${smtp_file:-/etc/synyp/app.env}
private_file "$smtp_file" alert-mail || exit 2
if [[ "$(setting SMTP_MODE "$smtp_file")" != approved-tls || "$(setting SMTP_PROVIDER_APPROVED "$smtp_file")" != yes ]]; then
  echo "alert-mail: real SMTP is not approved in $smtp_file (SMTP_MODE, SMTP_PROVIDER_APPROVED)" >&2
  exit 2
fi
host=$(setting SMTP_HOST "$smtp_file")
port=$(setting SMTP_PORT "$smtp_file")
port=${port:-465}
user=$(setting SMTP_USER "$smtp_file")
password=$(setting SMTP_PASSWORD "$smtp_file")
from=$(setting SMTP_FROM "$smtp_file")
address='^[^[:space:]<>@",]+@[A-Za-z0-9.-]+$'
[[ "$to" =~ $address ]] || { echo "alert-mail: MONITOR_MAIL_TO in $settings is empty or malformed" >&2; exit 2; }
sender=$from
if [[ "$from" =~ \<([^<>]+)\>$ ]]; then sender=${BASH_REMATCH[1]}; fi
[[ "$sender" =~ $address ]] || { echo "alert-mail: SMTP_FROM in $smtp_file is empty or malformed" >&2; exit 2; }
[[ "$host" =~ ^[A-Za-z0-9.-]+$ && "$port" =~ ^[0-9]+$ && -n "$user" && -n "$password" ]] ||
  { echo "alert-mail: SMTP_HOST, SMTP_PORT, SMTP_USER or SMTP_PASSWORD in $smtp_file is missing" >&2; exit 2; }
[[ "$password$user" != *$'\n'* ]] || { echo "alert-mail: SMTP credentials must be one line" >&2; exit 2; }
# Port 465 is TLS from the start (as in the app); other ports must upgrade with STARTTLS.
if (( port == 465 )); then url="smtps://$host:$port"; else url="smtp://$host:$port"; fi

IFS= read -r -d '' text || true
[[ -n "${text//[[:space:]]/}" ]] || { echo "alert-mail: empty message" >&2; exit 2; }
subject=${text%%$'\n'*}
message=$(mktemp)
trap 'rm -f "$message"' EXIT
{
  printf 'From: %s\r\nTo: %s\r\n' "$from" "$to"
  printf 'Subject: =?UTF-8?B?%s?=\r\n' "$(printf '%s' "$subject" | base64 -w0)"
  printf 'Date: %s\r\nMIME-Version: 1.0\r\n' "$(LC_ALL=C date -R)"
  printf 'Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n'
  while IFS= read -r line; do printf '%s\r\n' "$line"; done <<<"${text%$'\n'}"
} >"$message"

config=$(printf 'url = %s\nuser = %s\nmail-from = %s\nmail-rcpt = %s\nupload-file = %s\nssl-reqd\ntlsv1.2\n' \
  "$(curl_quote "$url")" "$(curl_quote "$user:$password")" "$(curl_quote "$sender")" \
  "$(curl_quote "$to")" "$(curl_quote "$message")")
if ! error=$(curl --silent --show-error --proto '=smtp,smtps' --max-time 30 --config - <<<"$config" 2>&1); then
  error=${error//"$password"/<password>}
  echo "alert-mail: sending failed: ${error//"$user"/<user>}" >&2
  exit 1
fi

#!/usr/bin/env bash
# Sends the text from stdin to a Telegram chat (Bot API sendMessage). Used as
# MONITOR_ALERT_COMMAND by ops/monitor/notify.sh; setup and a test message are described in
# docs/DEPLOY_PRODUCTION.md, section 11.
# TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are read only from the private settings file
# (MONITOR_ENV_FILE, default /etc/synyp/monitor.env, mode 0600), never from arguments or the
# environment. They reach curl in a config on its stdin, so `ps` does not show them, and
# curl errors are printed with the token masked.
# `alert-telegram.sh --chats` prints the chat ids of recent messages to the bot instead, to
# fill TELEGRAM_CHAT_ID.
set +x
set -euo pipefail
# shellcheck source=ops/monitor/settings.sh
source "$(dirname "${BASH_SOURCE[0]}")/settings.sh"
settings=${MONITOR_ENV_FILE:-/etc/synyp/monitor.env}
private_file "$settings" alert-telegram || exit 2
token=$(setting TELEGRAM_BOT_TOKEN "$settings")
chat=$(setting TELEGRAM_CHAT_ID "$settings")
api=$(setting TELEGRAM_API_URL "$settings")
api=${api:-https://api.telegram.org}
[[ "$token" =~ ^[0-9]+:[A-Za-z0-9_-]+$ ]] ||
  { echo "alert-telegram: TELEGRAM_BOT_TOKEN in $settings is empty or malformed" >&2; exit 2; }
# HTTPS only; plain HTTP is accepted for a local test server on 127.0.0.1.
if [[ "$api" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?$ ]]; then proto='=https'
elif [[ "$api" =~ ^http://127\.0\.0\.1:[0-9]+$ ]]; then proto='=http'
else echo "alert-telegram: TELEGRAM_API_URL in $settings must be an https:// address" >&2; exit 2; fi

# telegram <curl config>: the response on stdout; on failure a masked error on stderr.
telegram() {
  local output
  if ! output=$(curl --silent --show-error --fail --proto "$proto" --max-time 20 --retry 2 \
    --config - <<<"$1" 2>&1); then
    echo "alert-telegram: request failed: ${output//"$token"/<token>}" >&2
    return 1
  fi
  printf '%s' "$output"
}

if [[ "${1:-}" == --chats ]]; then
  response=$(telegram "url = $(curl_quote "$api/bot$token/getUpdates")") || exit 1
  ids=$(grep -o '"chat":{"id":-\{0,1\}[0-9]*' <<<"$response" | cut -d: -f3 | sort -u || true)
  [[ -n "$ids" ]] || { echo "alert-telegram: no messages yet; send any message to the bot first" >&2; exit 1; }
  printf '%s\n' "$ids"
  exit 0
fi

[[ "$chat" =~ ^-?[0-9]+$ || "$chat" =~ ^@[A-Za-z][A-Za-z0-9_]{4,}$ ]] ||
  { echo "alert-telegram: TELEGRAM_CHAT_ID in $settings is empty or malformed" >&2; exit 2; }
IFS= read -r -d '' text || true
[[ -n "${text//[[:space:]]/}" ]] || { echo "alert-telegram: empty message" >&2; exit 2; }
text=${text:0:3500} # Telegram accepts up to 4096 characters

config=$(printf 'url = %s\ndata-urlencode = %s\ndata-urlencode = %s\ndata-urlencode = "disable_web_page_preview=true"\n' \
  "$(curl_quote "$api/bot$token/sendMessage")" "$(curl_quote "chat_id=$chat")" "$(curl_quote "text=$text")")
telegram "$config" >/dev/null || exit 1

# shellcheck shell=bash
# Sourced by ops/monitor/alert-telegram.sh and alert-mail.sh. Reads KEY=value lines from
# a private settings file without executing it (the file is never sourced).

# private_file <path> <caller>: the file must be readable and closed to group and others.
private_file() {
  local mode owner
  [[ -f "$1" && -r "$1" ]] || { echo "$2: cannot read $1" >&2; return 1; }
  read -r mode owner < <(stat -c '%a %u' -- "$1") || { echo "$2: cannot check $1" >&2; return 1; }
  if [[ ! "$mode" =~ ^[0-7]+$ ]] || (( 8#$mode & 8#077 )) || [[ "$owner" != "$EUID" ]]; then
    echo "$2: $1 must belong to the user running the check and have mode 0600" >&2
    return 1
  fi
}

# setting <KEY> <path>: value of the last KEY= line, surrounding quotes removed.
setting() {
  local line value=
  while IFS= read -r line || [[ -n "$line" ]]; do
    line=${line%$'\r'}
    [[ "$line" == "$1="* ]] && value=${line#*=}
  done <"$2"
  if (( ${#value} >= 2 )) && [[ "$value" == \"*\" || "$value" == \'*\' ]]; then
    value=${value:1:${#value}-2}
  fi
  printf '%s' "$value"
}

# curl_quote <text>: the text as a double-quoted value for a curl config file.
curl_quote() {
  local text=${1//\\/\\\\}
  text=${text//\"/\\\"}
  text=${text//$'\r'/}
  text=${text//$'\t'/\\t}
  printf '"%s"' "${text//$'\n'/\\n}"
}

#!/usr/bin/env bash
# Outgoing connections of the app container: only the approved SMTP server. A program
# planted through the site then cannot reach a mining pool or a command server.
# The app has one network with a way out, "mail" in compose.production.yaml (bridge
# synyp-mail). This script puts a rule for that bridge into DOCKER-USER, the chain Docker
# leaves to the administrator. Run by synyp-egress.service before Docker starts and by
# synyp-egress.timer every 10 minutes, because the address of the SMTP host may change.
# Everything else is closed first, so a failure here stops the mail, not the protection.
# SMTP_HOST and SMTP_PORT are read from app.env without executing it.
set -euo pipefail
# shellcheck source=ops/monitor/settings.sh
source "$(dirname "${BASH_SOURCE[0]}")/../monitor/settings.sh"
bridge=synyp-mail
chain=SYNYP-EGRESS
app_env=${APP_ENV_FILE:-/etc/synyp/app.env}
cache=${EGRESS_CACHE:-/var/lib/synyp/egress-smtp}
ipt() { iptables -w 10 "$@"; }

ipt -N DOCKER-USER 2>/dev/null || true
if ipt -N "$chain" 2>/dev/null; then ipt -A "$chain" -j DROP; fi
ipt -C DOCKER-USER -i "$bridge" -j "$chain" 2>/dev/null || ipt -I DOCKER-USER 1 -i "$bridge" -j "$chain"

private_file "$app_env" egress || exit 2
host=$(setting SMTP_HOST "$app_env")
port=$(setting SMTP_PORT "$app_env")
port=${port:-465}
[[ "$host" =~ ^[A-Za-z0-9.-]+$ && "$port" =~ ^(465|587)$ ]] ||
  { echo "egress: no usable SMTP_HOST and SMTP_PORT in $app_env; outgoing connections stay closed" >&2; exit 2; }

ipv4='^([0-9]{1,3}\.){3}[0-9]{1,3}$'
mapfile -t addresses < <(timeout 20 getent ahostsv4 "$host" | awk '{print $1}' | sort -u | grep -E "$ipv4" || true)
if (( ${#addresses[@]} )); then
  mkdir -p "$(dirname "$cache")"
  printf '%s\n' "${addresses[@]}" >"$cache"
elif [[ -s "$cache" ]]; then
  echo "egress: $host was not resolved, the last known address is used" >&2
  mapfile -t addresses < <(grep -E "$ipv4" "$cache" || true)
fi
(( ${#addresses[@]} )) || { echo "egress: no address of $host; outgoing connections stay closed" >&2; exit 1; }

# --noflush keeps the other chains; the named chain is replaced in one step.
{
  printf '*filter\n:%s - [0:0]\n' "$chain"
  for address in "${addresses[@]}"; do
    printf -- '-A %s -d %s/32 -p tcp -m tcp --dport %s -j RETURN\n' "$chain" "$address" "$port"
  done
  printf -- '-A %s -j DROP\nCOMMIT\n' "$chain"
} | iptables-restore -w 10 --noflush
echo "egress: the app may connect only to $host port $port (${addresses[*]})"

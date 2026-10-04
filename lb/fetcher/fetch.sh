#!/bin/sh
# Pulls the Traefik dynamic config from the config Worker every $INTERVAL seconds.
#
# A response only replaces dynamic/routes.yml if it passes validation. If the Worker is down
# or returns something broken, the file stays as it is and Traefik keeps serving the last good
# config. Traefik hot-reloads the file on change without dropping in-flight requests.
#
#   fetch.sh          poll forever
#   fetch.sh --once   fetch once, exit non-zero if nothing valid was applied or already present
set -u
: "${CONFIG_URL:?CONFIG_URL is required}" "${CONFIG_TOKEN:?CONFIG_TOKEN is required}"
INTERVAL="${INTERVAL:-180}"
OUT_DIR="${OUT_DIR:-/dynamic}"
OUT="$OUT_DIR/routes.yml"
TMP="$OUT_DIR/routes.yml.tmp" # Traefik's file provider ignores the .tmp extension
HEADERS=/tmp/fetch.headers

log() { echo "$(date -u +%FT%TZ) $*"; }

fetch_once() {
  rm -f "$TMP"
  if ! code=$(curl -sS -o "$TMP" -D "$HEADERS" -w '%{http_code}' --max-time 20 --retry 2 --retry-delay 3 \
    -H "Authorization: Bearer $CONFIG_TOKEN" "$CONFIG_URL"); then
    log "fetch failed, keeping current config"
    rm -f "$TMP"
    return 1
  fi
  if [ "$code" != 200 ]; then
    log "fetch got HTTP $code ($(head -c 200 "$TMP" | tr '\n' ' ')), keeping current config"
    rm -f "$TMP"
    return 1
  fi
  # Every router needs a rule and a service that exists, and the backend auth header must be set.
  if ! jq -e '
      (.http.routers | type == "object" and length > 0)
      and (.http.services | type == "object" and length > 0)
      and ([.http.routers[] | (.rule | type == "string" and length > 0) and (.service | type == "string")] | all)
      and (([.http.routers[].service] - (.http.services | keys)) | length == 0)
      and (.http.middlewares["backend-auth"].headers.customRequestHeaders | type == "object" and length > 0)
    ' "$TMP" >/dev/null 2>&1; then
    log "config failed validation, keeping current config"
    rm -f "$TMP"
    return 1
  fi

  version=$(tr -d '\r' <"$HEADERS" | awk -F': ' 'tolower($1) == "x-config-version" { print $2 }')
  if [ -f "$OUT" ] && cmp -s "$TMP" "$OUT"; then
    rm -f "$TMP"
    return 0
  fi
  mv -f "$TMP" "$OUT"
  log "applied config v${version:-?}: $(jq -r '.http.routers | keys | join(", ")' "$OUT")"
}

if [ "${1:-}" = "--once" ]; then
  fetch_once || [ -s "$OUT" ]
  exit $?
fi

log "polling $CONFIG_URL every ${INTERVAL}s"
while :; do
  fetch_once || true
  sleep "$INTERVAL"
done

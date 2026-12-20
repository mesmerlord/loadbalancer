#!/usr/bin/env bash
# Install or update the LB stack on a server.
#
#   scripts/deploy.sh <ip>                  install/update and (re)start
#   scripts/deploy.sh <ip> --stop-legacy    also stop the old ~/aieasypic/loadbalancer container first
#
# Drain the server from DNS before running this on a live box (scripts/dns_pool.py drain <ip>).
set -euo pipefail

ip="${1:?usage: deploy.sh <ip> [--stop-legacy]}"
stop_legacy="${2:-}"
root="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=/dev/null
source "$root/.env.deploy"
remote="root@$ip"
dir=/opt/lb

echo "==> $ip: ensure docker compose v2"
ssh "$remote" 'docker compose version >/dev/null 2>&1 || {
  mkdir -p /usr/local/lib/docker/cli-plugins &&
  curl -fsSL "https://github.com/docker/compose/releases/latest/download/docker-compose-linux-$(uname -m)" \
    -o /usr/local/lib/docker/cli-plugins/docker-compose &&
  chmod +x /usr/local/lib/docker/cli-plugins/docker-compose && docker compose version; }'

echo "==> $ip: copy files to $dir"
ssh "$remote" "mkdir -p $dir/dynamic"
COPYFILE_DISABLE=1 tar --no-xattrs -C "$root/lb" --exclude ./dynamic --exclude ./.env --exclude ./.env.example -czf - . | ssh "$remote" "tar -C $dir -xzf -"
ssh "$remote" "umask 077 && cat > $dir/.env" <<EOF
CONFIG_URL=$LB_CONFIG_URL/v1/traefik
CONFIG_TOKEN=$LB_TOKEN
INTERVAL=180
EOF

echo "==> $ip: apply host sysctl and BBR"
ssh "$remote" "
  echo tcp_bbr > /etc/modules-load.d/bbr.conf
  modprobe tcp_bbr
  install -m 644 $dir/sysctl.conf /etc/sysctl.d/99-lb-tuning.conf
  sysctl -p /etc/sysctl.d/99-lb-tuning.conf
"

echo "==> $ip: build, pull, fetch initial config"
ssh "$remote" "cd $dir && docker compose build -q fetcher && docker compose pull -q traefik && docker compose run --rm fetcher --once"

if [ "$stop_legacy" = "--stop-legacy" ]; then
  echo "==> $ip: stop legacy traefik (kept for rollback, restart policy disabled)"
  ssh "$remote" 'for c in $(docker ps -q --filter name=loadbalancer.traefik); do docker update --restart=no "$c" >/dev/null && docker stop "$c"; done'
fi

echo "==> $ip: start"
ssh "$remote" "cd $dir && docker compose up -d --remove-orphans && sleep 3 && docker compose ps --format '{{.Name}}\t{{.Status}}'"

#!/usr/bin/env bash
# The product on the lab's own server, behind a Cloudflare Tunnel (backend/docs/DEPLOY.md). Run on the server, in the product's folder.
#
#   bash backend/deploy/ops/server.sh install <address>   once: writes .env, starts everything, waits until the site answers
#                                                          <address> is where people will open it, for example labo.example.com
#   bash backend/deploy/ops/server.sh update               after new code arrived (ship.sh does this): a backup, then the new version
#   bash backend/deploy/ops/server.sh rollback             back to the version before the last update (the database stays as it is)
#
# The site listens on this server only (127.0.0.1); the tunnel brings it to the internet over https.
# Settings that would open it otherwise are refused (see check_settings).
set -euo pipefail
# .env holds the database passwords and the key of two-step sign-in: every file written here is for this server's owner only
umask 077
# everything happens in backend/deploy, beside docker-compose.yml and its .env; the product's folder is two levels up
cd "$(dirname "$0")/.."
ROOT="$(cd ../.. && pwd)"

# An installation made before the backend had a folder of its own kept .env and the backups at the top: they move here
# once, so its passwords and its database are found again.
[[ -f .env || ! -f "$ROOT/.env" ]] || { mv "$ROOT/.env" .env; echo "Moved .env from $ROOT to $(pwd)."; }
[[ -e backups || ! -d "$ROOT/backups" ]] || { mv "$ROOT/backups" backups; echo "Moved backups/ from $ROOT to $(pwd)."; }

usage() { sed -n '4,7p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }

# set_key KEY VALUE: the line KEY=..., or "# KEY=..." left as an example, becomes KEY=VALUE; added at the end when absent
set_key() {
  K="$1" V="$2" awk 'BEGIN { k = ENVIRON["K"]; v = ENVIRON["V"] }
    !done && $0 ~ ("^(# )?" k "=") { print k "=" v; done = 1; next } { print }
    END { if (!done) print k "=" v }' .env > .env.new
  mv .env.new .env
  chmod 600 .env
}

# value_of KEY: its value in .env, without quotes; empty when absent
value_of() { sed -n "s/^$1=//p" .env | tail -1 | sed "s/^['\"]//; s/['\"]\$//"; }

# The secrets an installation needs, made here when absent: the server's own database role, and the key that seals the
# authenticator keys. Never replaced once set: a new SECRET_KEY would make every authenticator app unreadable.
ensure_secrets() {
  [[ -n "$(value_of APP_DB_PASSWORD)" ]] || { set_key APP_DB_PASSWORD "$(openssl rand -hex 24)"; echo "APP_DB_PASSWORD made: the server works as a role that cannot erase the audit trail."; }
  [[ -n "$(value_of SECRET_KEY)" ]] || { set_key SECRET_KEY "$(openssl rand -hex 32)"; echo "SECRET_KEY made: keep a copy of .env apart from the backups (backend/docs/DEPLOY.md)."; }
  chmod 600 .env
}

# What would expose the lab is refused, unless asked for on purpose:
#   MADAR_LAN=1    the site open to the lab's network on plain http (PORT with an address of this machine, COOKIE_SECURE=false)
#   MADAR_TRIAL=1  the demo's invented lab on an empty database (DEMO_ON_EMPTY)
check_settings() {
  local port secure demo
  port="$(value_of PORT)"; secure="$(value_of COOKIE_SECURE)"; demo="$(value_of DEMO_ON_EMPTY)"
  if [[ "${MADAR_LAN:-}" != 1 ]]; then
    [[ "$port" =~ ^127\.0\.0\.1:[0-9]+$ ]] || { echo "PORT=$port in .env opens the site beyond this server. Write PORT=127.0.0.1:<port>, or run with MADAR_LAN=1 if that is wanted." >&2; exit 1; }
    [[ ! "$secure" =~ ^(0|false|no|off)$ ]] || { echo "COOKIE_SECURE=false in .env lets the session cookie travel without https. Remove that line, or run with MADAR_LAN=1 for a closed network." >&2; exit 1; }
  fi
  if [[ "$demo" =~ ^(1|true|yes|on)$ && "${MADAR_TRIAL:-}" != 1 ]]; then
    echo "DEMO_ON_EMPTY is set in .env: an empty database would receive the invented demo lab and its known accounts. Remove it, or run with MADAR_TRIAL=1 for a trial." >&2
    exit 1
  fi
}

port_of_env() { sed -n 's/^PORT=\(.*:\)\{0,1\}\([0-9][0-9]*\)$/\2/p' .env | head -1; }

wait_ready() {
  local port; port="$(port_of_env)"; port="${port:-8787}"
  for _ in $(seq 1 90); do
    if curl -fsS "http://127.0.0.1:$port/api/health" >/dev/null 2>&1; then echo "The site answers on this server, port $port."; return 0; fi
    sleep 2
  done
  echo "The site did not answer within three minutes. See, in $(pwd): docker compose logs app" >&2
  return 1
}

accounts() { docker compose exec -T db psql -U madar -d madar -tAc "select count(*) from users" 2>/dev/null | tr -d '[:space:]'; }

need_docker() {
  docker compose version >/dev/null 2>&1 || { echo "Docker with its compose plugin is needed first (backend/docs/DEPLOY.md)." >&2; exit 1; }
}

install() {
  local address="${1:-}"
  [[ "$address" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$ ]] || usage
  need_docker
  if [[ -f .env ]]; then
    echo ".env exists already: kept as it is."
  else
    local port="${MADAR_PORT:-8787}"
    if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then
      echo "Port $port is already used on this server. Run again with MADAR_PORT=<a free port>, and give the tunnel that port." >&2
      exit 1
    fi
    # the first administrator's password: asked without showing it, or taken from ADMIN_PASSWORD. It must be replaced at the first sign-in.
    local pw="${ADMIN_PASSWORD:-}"
    until [[ ${#pw} -ge 12 && ${#pw} -le 200 && "$pw" != *"'"* && "$pw" != *\\* ]]; do
      [[ -n "$pw" ]] && echo "At least 12 characters, without ' or \\."
      read -rsp "Password of the first administrator (to be replaced at the first sign-in): " pw </dev/tty
      echo
    done
    # from here on it comes from .env only: Docker Compose would prefer a variable of this shell, and keep it after .env is cleared
    unset ADMIN_PASSWORD
    cp .env.example .env
    chmod 600 .env
    set_key POSTGRES_PASSWORD "$(openssl rand -hex 24)"
    set_key ADMIN_PASSWORD "'$pw'"
    set_key PORT "127.0.0.1:$port"
    set_key COOKIE_SECURE true
    set_key TRUST_PROXY true
    set_key PUBLIC_URL "https://$address"
    echo ".env written: database passwords of its own, https, and the site on this server only."
  fi
  ensure_secrets
  check_settings
  docker compose up -d --build
  wait_ready
  # the first password has done its work once an account exists: it is not kept on disk, nor in the running server
  if grep -q "^ADMIN_PASSWORD=..*" .env && [[ "$(accounts)" =~ ^[1-9] ]]; then
    set_key ADMIN_PASSWORD ""
    docker compose up -d
    wait_ready
  fi
  cat <<EOF

Installed. Next, in backend/docs/DEPLOY.md:
  1. the Cloudflare Tunnel: https://$address to http://localhost:$(port_of_env)
  2. sign in at https://$address as "$(sed -n 's/^ADMIN_USERNAME=//p' .env)" and choose your own password
  3. e-mail alerts: SMTP_URL and MAIL_FROM in $(pwd)/.env, then, in that folder: docker compose up -d
EOF
}

# Free space on the disk of this folder, in MB.
free_mb() { df -Pk . | awk 'NR == 2 { print int($4 / 1024) }'; }

backup_now() {
  # the backup service makes it if it runs; otherwise a one-off container of the same image does
  if docker compose ps --status running --services 2>/dev/null | grep -qx backup; then
    docker compose exec -T backup /bin/sh /ops/backup.sh once
  else
    docker compose run --rm -T backup once
  fi
}

update() {
  [[ -f .env ]] || { echo "Not installed yet: bash backend/deploy/ops/server.sh install <address>" >&2; exit 1; }
  need_docker
  # building a new version and a new backup both need room; a full disk stops the database itself
  if (( $(free_mb) < 2048 )); then
    echo "Less than 2 GB free on this disk ($(free_mb) MB). Make room first (old copies in $(pwd)/backups, docker image prune) and try again." >&2
    exit 1
  fi
  check_settings
  # a copy of the database first: a new version may change its tables, and this copy is the way back. No copy, no update.
  backup_now || { echo "The backup failed, so nothing was updated. See, in $(pwd): docker compose logs backup" >&2; exit 1; }
  ensure_secrets
  # the database's image gets its security fixes (same major version), and the product is built on a fresh base image
  docker compose pull db backup
  docker compose build --pull
  docker compose up -d
  wait_ready
  # the images of earlier versions are no longer used by anything
  docker image prune -f >/dev/null || true
  (( $(free_mb) < 5120 )) && echo "Note: less than 5 GB free on this disk ($(free_mb) MB)." || true
}

# The code of the version before the last update, which ship.sh keeps on this server. The database is not touched:
# to bring its records back too, put back the copy made just before the update (backend/docs/DEPLOY.md, Backups).
rollback() {
  [[ -f .env ]] || { echo "Not installed yet." >&2; exit 1; }
  need_docker
  # ship.sh keeps the code's history beside the product's folder: /opt/madar-labs.git for /opt/madar-labs
  local repo; repo="$ROOT.git"
  git --git-dir="$repo" rev-parse -q --verify refs/heads/live-prev >/dev/null \
    || { echo "No earlier version is kept here (one is kept from the second update sent by ship.sh on)." >&2; exit 1; }
  git --git-dir="$repo" --work-tree="$ROOT" reset -q --hard live-prev
  echo "Back to $(git --git-dir="$repo" log -1 --format='%h %s' live-prev)"
  # a version from before the backend had a folder of its own runs from the top of the product's folder
  if [[ ! -f docker-compose.yml && -f "$ROOT/docker-compose.yml" ]]; then
    mv .env "$ROOT/.env"; [[ ! -d backups || -e "$ROOT/backups" ]] || mv backups "$ROOT/backups"
    cd "$ROOT"
    echo "That version keeps .env at the top of $ROOT: moved back there."
  fi
  check_settings
  docker compose up -d --build
  wait_ready
}

case "${1:-}" in
  install) shift; install "$@" ;;
  update) update ;;
  rollback) rollback ;;
  *) usage ;;
esac

#!/usr/bin/env bash
# Onyx 7.3 Stage 6 setup — studio, local auth, Caddy. Does not touch the live site.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ONYX_SRC="$(cd "${SCRIPT_DIR}/.." && pwd)"
OPT_ROOT="/opt/onyx"
ENV_FILE="${OPT_ROOT}/.env"
COMPOSE_FILE="${OPT_ROOT}/docker-compose.yml"

log() {
  printf '[onyx-stage6] %s\n' "$*"
}

die() {
  printf '[onyx-stage6] ERROR: %s\n' "$*" >&2
  exit 1
}

need_root() {
  if [[ "${EUID}" -ne 0 ]]; then
    die "пусни скрипта като root: sudo bash ${SCRIPT_DIR}/stage6-setup.sh"
  fi
}

require_ubuntu_2404() {
  if [[ ! -r /etc/os-release ]]; then
    die "липсва /etc/os-release — скриптът е за Ubuntu 24.04"
  fi
  # shellcheck disable=SC1091
  . /etc/os-release
  if [[ "${ID:-}" != "ubuntu" || "${VERSION_ID:-}" != "24.04" ]]; then
    die "очакван Ubuntu 24.04, намерен ${PRETTY_NAME:-unknown}"
  fi
}

require_stage5() {
  [[ -f "${ENV_FILE}" ]] || die "липсва ${ENV_FILE} — първо пусни Stage 2–5"
  systemctl is-active --quiet onyx-core || die "onyx-core.service не е active"
  [[ -f "${ONYX_SRC}/core/migrations/004_agents.sql" ]] || die "липсва 004_agents.sql"
}

sync_runtime_files() {
  log "синхронизирам Stage 6 файлове в ${OPT_ROOT}"
  install -d -m 0755 \
    "${OPT_ROOT}/core" \
    "${OPT_ROOT}/scripts" \
    "${OPT_ROOT}/studio" \
    "${OPT_ROOT}/workspace/uploads" \
    "${OPT_ROOT}/workspace/inbox"
  cp -a "${ONYX_SRC}/core/." "${OPT_ROOT}/core/"
  cp -a "${ONYX_SRC}/requirements.txt" "${OPT_ROOT}/requirements.txt"
  cp -a "${ONYX_SRC}/docker-compose.yml" "${COMPOSE_FILE}"
  cp -a "${ONYX_SRC}/Caddyfile" "${OPT_ROOT}/Caddyfile"
  cp -a "${ONYX_SRC}/scripts/stage6-setup.sh" "${OPT_ROOT}/scripts/stage6-setup.sh"
  cp -a "${ONYX_SRC}/scripts/stage6-verify.sh" "${OPT_ROOT}/scripts/stage6-verify.sh"
  if command -v rsync >/dev/null 2>&1; then
    # Логото и аватарите живеят само на сървъра. Без тези изключения --delete ги трие.
    rsync -a --delete --exclude node_modules --exclude dist --exclude /public/brand --exclude /public/avatars \
      "${ONYX_SRC}/studio/" "${OPT_ROOT}/studio/"
  else
    cp -a "${ONYX_SRC}/studio/." "${OPT_ROOT}/studio/"
  fi
}

append_env_if_missing() {
  local key="$1"
  local value="$2"
  if grep -Eq "^${key}=" "${ENV_FILE}"; then
    log "${key} вече е в ${ENV_FILE}"
    return
  fi
  printf '%s=%s\n' "${key}" "${value}" >>"${ENV_FILE}"
  log "добавих ${key} в ${ENV_FILE}"
}

ensure_stage6_env() {
  append_env_if_missing "ONYX_JWT_SECRET" "$(openssl rand -hex 32)"
  append_env_if_missing "ONYX_COOKIE_SECURE" "false"
  append_env_if_missing "ONYX_DOMAIN" ""
  append_env_if_missing "ONYX_TLS_MODE" "internal"
  append_env_if_missing "ONYX_ACME_EMAIL" "onyx@localhost"
  if ! grep -Eq '^ONYX_PASSWORD_HASH=..+' "${ENV_FILE}"; then
    die "липсва ONYX_PASSWORD_HASH — генерирай bcrypt hash и го сложи в ${ENV_FILE} преди setup"
  fi
  set -a
  # shellcheck disable=SC1090,SC1091
  . "${ENV_FILE}"
  set +a
  if [[ -n "${ONYX_DOMAIN:-}" ]]; then
    log "домейн ${ONYX_DOMAIN}: Caddy ще ползва Let's Encrypt"
    if grep -Eq '^ONYX_TLS_MODE=' "${ENV_FILE}"; then
      sed -i 's/^ONYX_TLS_MODE=.*/ONYX_TLS_MODE=/' "${ENV_FILE}"
    fi
    if grep -Eq '^ONYX_COOKIE_SECURE=' "${ENV_FILE}"; then
      sed -i 's/^ONYX_COOKIE_SECURE=.*/ONYX_COOKIE_SECURE=true/' "${ENV_FILE}"
    fi
    cat >"${OPT_ROOT}/Caddyfile" <<EOF
{
	email ${ONYX_ACME_EMAIL:-onyx@localhost}
}

(onyx_app) {
	encode gzip
	handle /api/* {
		reverse_proxy 127.0.0.1:8000
	}
	handle {
		root * /opt/onyx/studio/dist
		try_files {path} /index.html
		file_server
	}
}

${ONYX_DOMAIN} {
	import onyx_app
}
EOF
  else
    log "няма ONYX_DOMAIN — Caddy остава с tls internal"
  fi
}

install_python_deps() {
  log "инсталирам bcrypt, PyJWT, psutil и python-multipart"
  if [[ ! -x "${OPT_ROOT}/.venv/bin/python" ]]; then
    python3.12 -m venv "${OPT_ROOT}/.venv"
  fi
  "${OPT_ROOT}/.venv/bin/pip" install --upgrade pip
  "${OPT_ROOT}/.venv/bin/pip" install -r "${OPT_ROOT}/requirements.txt"
}

install_node_if_needed() {
  if command -v npm >/dev/null 2>&1; then
    return
  fi
  log "инсталирам Node.js 22 за Studio build"
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
}

build_studio() {
  log "строя onyx/studio"
  install_node_if_needed
  (cd "${OPT_ROOT}/studio" && npm install && npm run build)
  [[ -f "${OPT_ROOT}/studio/dist/index.html" ]] || die "studio build не създаде dist/index.html"
}

apply_migration() {
  log "прилагам 004_agents.sql"
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" exec -T onyx-postgres \
    psql -U onyx -d onyx -v ON_ERROR_STOP=1 <"${OPT_ROOT}/core/migrations/004_agents.sql"
}

start_caddy() {
  log "пускам Caddy на 80/443"
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d onyx-caddy
}

restart_core() {
  log "рестартирам onyx-core.service"
  systemctl restart onyx-core
  local attempt
  for attempt in $(seq 1 40); do
    if curl -fsS "http://127.0.0.1:8000/api/health" >/dev/null 2>&1; then
      log "onyx-core отговаря след Stage 6 (опит ${attempt})"
      return
    fi
    sleep 1
  done
  systemctl --no-pager --full status onyx-core || true
  die "onyx-core не стартира след Stage 6 setup"
}

main() {
  need_root
  require_ubuntu_2404
  require_stage5

  log "старт на Stage 6 setup от ${ONYX_SRC}"
  sync_runtime_files
  ensure_stage6_env
  install_python_deps
  apply_migration
  build_studio
  restart_core
  start_caddy

  log "Stage 6 setup завърши. Следва: sudo bash ${SCRIPT_DIR}/stage6-verify.sh"
}

main "$@"

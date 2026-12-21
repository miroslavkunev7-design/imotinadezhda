#!/usr/bin/env bash
# Onyx Stage 2 setup — idempotent local memory core on Ubuntu 24.04.
# Does not touch the live imotinadezhda site, CRM, or production workflows.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ONYX_SRC="$(cd "${SCRIPT_DIR}/.." && pwd)"
OPT_ROOT="/opt/onyx"
ENV_FILE="${OPT_ROOT}/.env"
COMPOSE_FILE="${OPT_ROOT}/docker-compose.yml"
OLLAMA_OVERRIDE_DIR="/etc/systemd/system/ollama.service.d"
OLLAMA_STAGE2_OVERRIDE="${OLLAMA_OVERRIDE_DIR}/onyx-stage2.conf"
SERVICE_SRC="${ONYX_SRC}/systemd/onyx-core.service"
SERVICE_DST="/etc/systemd/system/onyx-core.service"

log() {
  printf '[onyx-stage2] %s\n' "$*"
}

die() {
  printf '[onyx-stage2] ERROR: %s\n' "$*" >&2
  exit 1
}

need_root() {
  if [[ "${EUID}" -ne 0 ]]; then
    die "пусни скрипта като root: sudo bash ${SCRIPT_DIR}/stage2-setup.sh"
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

require_stage1() {
  command -v docker >/dev/null 2>&1 || die "липсва Docker — първо пусни Stage 1 bootstrap"
  docker compose version >/dev/null 2>&1 || die "липсва Docker Compose plugin"
  command -v ollama >/dev/null 2>&1 || die "липсва Ollama — първо пусни Stage 1 bootstrap"
  command -v python3.12 >/dev/null 2>&1 || die "липсва python3.12"
  [[ -f "${ONYX_SRC}/core/migrations/001_init.sql" ]] || die "липсва миграцията 001_init.sql"
}

set_timezone() {
  log "настройвам часова зона Europe/Sofia"
  timedatectl set-timezone Europe/Sofia
}

configure_ollama_keepalive() {
  log "добавям OLLAMA_KEEP_ALIVE=15m към Ollama systemd override"
  install -d -m 0755 "${OLLAMA_OVERRIDE_DIR}"
  cat >"${OLLAMA_STAGE2_OVERRIDE}" <<'EOF'
# Managed by onyx/scripts/stage2-setup.sh
[Service]
Environment="OLLAMA_KEEP_ALIVE=15m"
EOF
  systemctl daemon-reload
  systemctl restart ollama
}

random_secret() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 24
  else
    python3.12 -c 'import secrets; print(secrets.token_hex(24))'
  fi
}

sync_runtime_files() {
  log "подготвям ${OPT_ROOT}"
  install -d -m 0755 \
    "${OPT_ROOT}" \
    "${OPT_ROOT}/core" \
    "${OPT_ROOT}/memory" \
    "${OPT_ROOT}/scripts" \
    "${OPT_ROOT}/systemd"

  cp -a "${ONYX_SRC}/core/." "${OPT_ROOT}/core/"
  cp -a "${ONYX_SRC}/requirements.txt" "${OPT_ROOT}/requirements.txt"
  cp -a "${ONYX_SRC}/docker-compose.yml" "${OPT_ROOT}/docker-compose.yml"
  cp -a "${ONYX_SRC}/.env.example" "${OPT_ROOT}/.env.example"
  cp -a "${ONYX_SRC}/systemd/onyx-core.service" "${OPT_ROOT}/systemd/onyx-core.service"
  cp -a "${ONYX_SRC}/scripts/stage2-setup.sh" "${OPT_ROOT}/scripts/stage2-setup.sh"
  cp -a "${ONYX_SRC}/scripts/stage2-verify.sh" "${OPT_ROOT}/scripts/stage2-verify.sh"
}

ensure_env_file() {
  local password token
  if [[ -f "${ENV_FILE}" ]]; then
    log "${ENV_FILE} вече съществува — не презаписвам секретите"
    return
  fi

  password="$(random_secret)"
  token="$(random_secret)"
  umask 077
  cat >"${ENV_FILE}" <<EOF
POSTGRES_DB=onyx
POSTGRES_USER=onyx
POSTGRES_PASSWORD=${password}
ONYX_API_TOKEN=${token}
OLLAMA_URL=http://127.0.0.1:11434
ONYX_CORE_MODEL=onyx:core
ONYX_EMBED_MODEL=bge-m3
ONYX_MEMORY_DIR=/opt/onyx/memory
POSTGRES_HOST=127.0.0.1
POSTGRES_PORT=5432
ONYX_API_HOST=127.0.0.1
ONYX_API_PORT=8000
EOF
  chmod 0600 "${ENV_FILE}"
  log "създадох ${ENV_FILE} с локални секрети"
}

start_postgres() {
  log "стартирам onyx-postgres само на 127.0.0.1:5432"
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d onyx-postgres

  local attempt
  for attempt in $(seq 1 40); do
    if docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" exec -T onyx-postgres \
      pg_isready -U onyx -d onyx >/dev/null 2>&1; then
      log "Postgres е готов (опит ${attempt})"
      return
    fi
    sleep 1
  done
  die "onyx-postgres не стана healthy навреме"
}

apply_migration() {
  log "прилагам 001_init.sql"
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" exec -T onyx-postgres \
    psql -U onyx -d onyx -v ON_ERROR_STOP=1 <"${OPT_ROOT}/core/migrations/001_init.sql"
}

install_python_env() {
  log "подготвям Python 3.12 venv и зависимости"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install -y python3.12 python3.12-venv python3-pip openssl

  if [[ ! -x "${OPT_ROOT}/.venv/bin/python" ]]; then
    python3.12 -m venv "${OPT_ROOT}/.venv"
  fi
  "${OPT_ROOT}/.venv/bin/pip" install --upgrade pip
  "${OPT_ROOT}/.venv/bin/pip" install -r "${OPT_ROOT}/requirements.txt"
}

install_service() {
  log "инсталирам и стартирам onyx-core.service"
  cp -a "${SERVICE_SRC}" "${SERVICE_DST}"
  systemctl daemon-reload
  systemctl enable onyx-core
  systemctl restart onyx-core

  local attempt
  for attempt in $(seq 1 40); do
    if curl -fsS "http://127.0.0.1:8000/api/health" >/dev/null 2>&1; then
      log "onyx-core отговаря на 127.0.0.1:8000 (опит ${attempt})"
      return
    fi
    sleep 1
  done
  systemctl --no-pager --full status onyx-core || true
  die "onyx-core не стартира на 127.0.0.1:8000"
}

main() {
  need_root
  require_ubuntu_2404
  require_stage1

  log "старт на Stage 2 setup от ${ONYX_SRC}"
  set_timezone
  configure_ollama_keepalive
  sync_runtime_files
  ensure_env_file
  start_postgres
  apply_migration
  install_python_env
  install_service

  log "Stage 2 setup завърши. Следва: sudo bash ${SCRIPT_DIR}/stage2-verify.sh"
}

main "$@"

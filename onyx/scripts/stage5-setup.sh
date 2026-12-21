#!/usr/bin/env bash
# Onyx 7.3 Stage 5 setup — local automations on Ubuntu 24.04.
# Does not touch the live imotinadezhda site, CRM, or production workflows.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ONYX_SRC="$(cd "${SCRIPT_DIR}/.." && pwd)"
OPT_ROOT="/opt/onyx"
ENV_FILE="${OPT_ROOT}/.env"
COMPOSE_FILE="${OPT_ROOT}/docker-compose.yml"

log() {
  printf '[onyx-stage5] %s\n' "$*"
}

die() {
  printf '[onyx-stage5] ERROR: %s\n' "$*" >&2
  exit 1
}

need_root() {
  if [[ "${EUID}" -ne 0 ]]; then
    die "пусни скрипта като root: sudo bash ${SCRIPT_DIR}/stage5-setup.sh"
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

require_stage4() {
  [[ -f "${ENV_FILE}" ]] || die "липсва ${ENV_FILE} — първо пусни Stage 2–4"
  systemctl is-active --quiet onyx-core || die "onyx-core.service не е active"
  docker image inspect onyx-sandbox:latest >/dev/null 2>&1 || die "липсва onyx-sandbox:latest — първо пусни Stage 4"
  [[ -f "${ONYX_SRC}/core/migrations/003_automations.sql" ]] || die "липсва 003_automations.sql"
}

sync_runtime_files() {
  log "синхронизирам Stage 5 файлове в ${OPT_ROOT}"
  install -d -m 0755 \
    "${OPT_ROOT}/core" \
    "${OPT_ROOT}/scripts" \
    "${OPT_ROOT}/workspace/inbox" \
    "${OPT_ROOT}/workspace/outputs" \
    "${OPT_ROOT}/workspace/runs"
  cp -a "${ONYX_SRC}/core/." "${OPT_ROOT}/core/"
  cp -a "${ONYX_SRC}/requirements.txt" "${OPT_ROOT}/requirements.txt"
  cp -a "${ONYX_SRC}/scripts/stage5-setup.sh" "${OPT_ROOT}/scripts/stage5-setup.sh"
  cp -a "${ONYX_SRC}/scripts/stage5-verify.sh" "${OPT_ROOT}/scripts/stage5-verify.sh"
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

ensure_stage5_env() {
  append_env_if_missing "ONYX_TIMEZONE" "Europe/Sofia"
  append_env_if_missing "ONYX_INBOX_DIR" "/opt/onyx/workspace/inbox"
}

install_python_deps() {
  log "инсталирам APScheduler, croniter и watchdog"
  if [[ ! -x "${OPT_ROOT}/.venv/bin/python" ]]; then
    python3.12 -m venv "${OPT_ROOT}/.venv"
  fi
  "${OPT_ROOT}/.venv/bin/pip" install --upgrade pip
  "${OPT_ROOT}/.venv/bin/pip" install -r "${OPT_ROOT}/requirements.txt"
}

apply_migration() {
  log "прилагам 003_automations.sql"
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" exec -T onyx-postgres \
    psql -U onyx -d onyx -v ON_ERROR_STOP=1 <"${OPT_ROOT}/core/migrations/003_automations.sql"
}

restart_core() {
  log "рестартирам onyx-core.service"
  systemctl restart onyx-core
  local attempt
  for attempt in $(seq 1 40); do
    if curl -fsS "http://127.0.0.1:8000/api/health" >/dev/null 2>&1; then
      log "onyx-core отговаря след Stage 5 (опит ${attempt})"
      return
    fi
    sleep 1
  done
  systemctl --no-pager --full status onyx-core || true
  die "onyx-core не стартира след Stage 5 setup"
}

main() {
  need_root
  require_ubuntu_2404
  require_stage4

  log "старт на Stage 5 setup от ${ONYX_SRC}"
  sync_runtime_files
  ensure_stage5_env
  install_python_deps
  apply_migration
  restart_core

  log "Stage 5 setup завърши. Следва: sudo bash ${SCRIPT_DIR}/stage5-verify.sh"
}

main "$@"

#!/usr/bin/env bash
# Onyx 7.3 Stage 8 setup — sleep consolidation, encrypted backups, watchdog.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ONYX_SRC="$(cd "${SCRIPT_DIR}/.." && pwd)"
OPT_ROOT="/opt/onyx"
ENV_FILE="${OPT_ROOT}/.env"
KEY_FILE="${OPT_ROOT}/ops/backup.key"

log() {
  printf '[onyx-stage8] %s\n' "$*"
}

die() {
  printf '[onyx-stage8] ERROR: %s\n' "$*" >&2
  exit 1
}

need_root() {
  if [[ "${EUID}" -ne 0 ]]; then
    die "пусни скрипта като root: sudo bash ${SCRIPT_DIR}/stage8-setup.sh"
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

require_stage7() {
  [[ -f "${ENV_FILE}" ]] || die "липсва ${ENV_FILE} — първо пусни Stage 2–7"
  systemctl is-active --quiet onyx-core || die "onyx-core.service не е active"
}

sync_runtime_files() {
  log "синхронизирам Stage 8 файлове в ${OPT_ROOT}"
  install -d -m 0755 \
    "${OPT_ROOT}/core" \
    "${OPT_ROOT}/ops" \
    "${OPT_ROOT}/scripts" \
    "${OPT_ROOT}/systemd" \
    "${OPT_ROOT}/backups" \
    "${OPT_ROOT}/memory/daily"
  cp -a "${ONYX_SRC}/core/." "${OPT_ROOT}/core/"
  cp -a "${ONYX_SRC}/ops/." "${OPT_ROOT}/ops/"
  cp -a "${ONYX_SRC}/scripts/stage8-setup.sh" "${OPT_ROOT}/scripts/stage8-setup.sh"
  cp -a "${ONYX_SRC}/scripts/stage8-verify.sh" "${OPT_ROOT}/scripts/stage8-verify.sh"
  cp -a "${ONYX_SRC}/systemd/." "${OPT_ROOT}/systemd/"
  chmod 0755 "${OPT_ROOT}/ops/backup.sh" "${OPT_ROOT}/ops/restore.sh"
}

install_age_and_key() {
  log "инсталирам age"
  apt-get update
  apt-get install -y age
  if [[ ! -f "${KEY_FILE}" ]]; then
    age-keygen -o "${KEY_FILE}"
  fi
  chmod 600 "${KEY_FILE}"
  log "ВАЖНО: копирай ${KEY_FILE} извън сървъра. Без ключа backup архивите не могат да се възстановят."
}

install_timers() {
  install -m 0644 "${OPT_ROOT}/systemd/onyx-backup.service" /etc/systemd/system/onyx-backup.service
  install -m 0644 "${OPT_ROOT}/systemd/onyx-backup.timer" /etc/systemd/system/onyx-backup.timer
  install -m 0644 "${OPT_ROOT}/systemd/onyx-watchdog.service" /etc/systemd/system/onyx-watchdog.service
  install -m 0644 "${OPT_ROOT}/systemd/onyx-watchdog.timer" /etc/systemd/system/onyx-watchdog.timer
  systemctl daemon-reload
  systemctl enable --now onyx-backup.timer
  systemctl enable --now onyx-watchdog.timer
}

restart_core() {
  log "рестартирам onyx-core.service за нощния scheduler 03:00 Europe/Sofia"
  systemctl restart onyx-core
  local attempt
  for attempt in $(seq 1 40); do
    if curl -fsS "http://127.0.0.1:8000/api/health" >/dev/null 2>&1; then
      log "onyx-core отговаря след Stage 8 (опит ${attempt})"
      return
    fi
    sleep 1
  done
  systemctl --no-pager --full status onyx-core || true
  die "onyx-core не стартира след Stage 8 setup"
}

main() {
  need_root
  require_ubuntu_2404
  require_stage7

  log "старт на Stage 8 setup от ${ONYX_SRC}"
  sync_runtime_files
  install_age_and_key
  install_timers
  restart_core

  log "Stage 8 setup завърши. Следва: sudo bash ${SCRIPT_DIR}/stage8-verify.sh"
}

main "$@"

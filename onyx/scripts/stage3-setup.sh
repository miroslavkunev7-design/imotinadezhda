#!/usr/bin/env bash
# Onyx Stage 3 setup — idempotent cognitive layer on Ubuntu 24.04.
# Does not touch the live imotinadezhda site, CRM, or production workflows.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ONYX_SRC="$(cd "${SCRIPT_DIR}/.." && pwd)"
OPT_ROOT="/opt/onyx"
ENV_FILE="${OPT_ROOT}/.env"
MODELFILE="${ONYX_SRC}/modelfiles/onyx-deep.Modelfile"

log() {
  printf '[onyx-stage3] %s\n' "$*"
}

die() {
  printf '[onyx-stage3] ERROR: %s\n' "$*" >&2
  exit 1
}

need_root() {
  if [[ "${EUID}" -ne 0 ]]; then
    die "пусни скрипта като root: sudo bash ${SCRIPT_DIR}/stage3-setup.sh"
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

require_stage2() {
  command -v ollama >/dev/null 2>&1 || die "липсва Ollama — първо пусни Stage 1 и Stage 2"
  [[ -f "${ENV_FILE}" ]] || die "липсва ${ENV_FILE} — първо пусни Stage 2 setup"
  systemctl is-active --quiet onyx-core || die "onyx-core.service не е active — първо пусни Stage 2"
  [[ -f "${MODELFILE}" ]] || die "липсва ${MODELFILE}"
}

sync_runtime_files() {
  log "копирам core, skills и modelfiles в ${OPT_ROOT}"
  install -d -m 0755 \
    "${OPT_ROOT}/core" \
    "${OPT_ROOT}/skills" \
    "${OPT_ROOT}/modelfiles" \
    "${OPT_ROOT}/scripts"

  cp -a "${ONYX_SRC}/core/." "${OPT_ROOT}/core/"
  cp -a "${ONYX_SRC}/skills/." "${OPT_ROOT}/skills/"
  cp -a "${ONYX_SRC}/modelfiles/." "${OPT_ROOT}/modelfiles/"
  cp -a "${ONYX_SRC}/scripts/stage3-setup.sh" "${OPT_ROOT}/scripts/stage3-setup.sh"
  cp -a "${ONYX_SRC}/scripts/stage3-verify.sh" "${OPT_ROOT}/scripts/stage3-verify.sh"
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

ensure_stage3_env() {
  append_env_if_missing "ONYX_DEEP_MODEL" "onyx:deep"
  append_env_if_missing "ONYX_SKILLS_DIR" "/opt/onyx/skills"
}

pull_and_create_deep_model() {
  local base
  base="$(awk '$1 == "FROM" { print $2; exit }' "${MODELFILE}")"
  log "изтеглям ${base} и създавам onyx:deep"
  ollama pull "${base}"
  ollama create onyx:deep -f "${MODELFILE}"
  ollama list
}

restart_core() {
  log "рестартирам onyx-core.service"
  systemctl restart onyx-core
  local attempt
  for attempt in $(seq 1 40); do
    if curl -fsS "http://127.0.0.1:8000/api/health" >/dev/null 2>&1; then
      log "onyx-core отговаря след рестарт (опит ${attempt})"
      return
    fi
    sleep 1
  done
  systemctl --no-pager --full status onyx-core || true
  die "onyx-core не стартира след Stage 3 setup"
}

main() {
  need_root
  require_ubuntu_2404
  require_stage2

  log "старт на Stage 3 setup от ${ONYX_SRC}"
  sync_runtime_files
  ensure_stage3_env
  pull_and_create_deep_model
  restart_core

  log "Stage 3 setup завърши. Следва: sudo bash ${SCRIPT_DIR}/stage3-verify.sh"
}

main "$@"

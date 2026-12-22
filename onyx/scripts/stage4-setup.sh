#!/usr/bin/env bash
# Onyx / Marshal DOT Stage 4 setup — local tools on Ubuntu 24.04.
# Does not touch the live imotinadezhda site, CRM, or production workflows.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ONYX_SRC="$(cd "${SCRIPT_DIR}/.." && pwd)"
OPT_ROOT="/opt/onyx"
ENV_FILE="${OPT_ROOT}/.env"
COMPOSE_FILE="${OPT_ROOT}/docker-compose.yml"
SEARX_SETTINGS_SRC="${ONYX_SRC}/searxng/settings.yml"
SEARX_SETTINGS_DST="${OPT_ROOT}/searxng/settings.yml"

log() {
  printf '[onyx-stage4] %s\n' "$*"
}

die() {
  printf '[onyx-stage4] ERROR: %s\n' "$*" >&2
  exit 1
}

need_root() {
  if [[ "${EUID}" -ne 0 ]]; then
    die "пусни скрипта като root: sudo bash ${SCRIPT_DIR}/stage4-setup.sh"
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

require_stage3() {
  command -v docker >/dev/null 2>&1 || die "липсва Docker"
  docker compose version >/dev/null 2>&1 || die "липсва Docker Compose plugin"
  command -v ollama >/dev/null 2>&1 || die "липсва Ollama"
  [[ -f "${ENV_FILE}" ]] || die "липсва ${ENV_FILE} — първо пусни Stage 2/3"
  systemctl is-active --quiet onyx-core || die "onyx-core.service не е active"
  ollama list | grep -Eq '^onyx:deep([[:space:]]|$)' || die "липсва onyx:deep — първо пусни Stage 3"
  [[ -f "${SEARX_SETTINGS_SRC}" ]] || die "липсва ${SEARX_SETTINGS_SRC}"
  [[ -f "${ONYX_SRC}/sandbox/Dockerfile" ]] || die "липсва sandbox Dockerfile"
}

sync_runtime_files() {
  log "синхронизирам Stage 4 файлове в ${OPT_ROOT}"
  install -d -m 0755 \
    "${OPT_ROOT}/core" \
    "${OPT_ROOT}/skills" \
    "${OPT_ROOT}/modelfiles" \
    "${OPT_ROOT}/scripts" \
    "${OPT_ROOT}/searxng" \
    "${OPT_ROOT}/sandbox" \
    "${OPT_ROOT}/workspace/outputs" \
    "${OPT_ROOT}/workspace/runs" \
    "${OPT_ROOT}/bin" \
    "${OPT_ROOT}/models"

  cp -a "${ONYX_SRC}/core/." "${OPT_ROOT}/core/"
  cp -a "${ONYX_SRC}/skills/." "${OPT_ROOT}/skills/"
  cp -a "${ONYX_SRC}/modelfiles/." "${OPT_ROOT}/modelfiles/"
  cp -a "${ONYX_SRC}/requirements.txt" "${OPT_ROOT}/requirements.txt"
  cp -a "${ONYX_SRC}/docker-compose.yml" "${OPT_ROOT}/docker-compose.yml"
  cp -a "${ONYX_SRC}/sandbox/Dockerfile" "${OPT_ROOT}/sandbox/Dockerfile"
  cp -a "${ONYX_SRC}/scripts/stage4-setup.sh" "${OPT_ROOT}/scripts/stage4-setup.sh"
  cp -a "${ONYX_SRC}/scripts/stage4-verify.sh" "${OPT_ROOT}/scripts/stage4-verify.sh"
  if [[ ! -f "${SEARX_SETTINGS_DST}" ]]; then
    cp -a "${SEARX_SETTINGS_SRC}" "${SEARX_SETTINGS_DST}"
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

ensure_stage4_env() {
  append_env_if_missing "ONYX_SEARXNG_URL" "http://127.0.0.1:8888"
  append_env_if_missing "ONYX_WORKSPACE_DIR" "/opt/onyx/workspace"
  append_env_if_missing "ONYX_SANDBOX_IMAGE" "onyx-sandbox:latest"
  append_env_if_missing "ONYX_AGENT_NAME" "Onyx 7.3"
  append_env_if_missing "ONYX_AGENT_VERSION" "7.3"
  append_env_if_missing "ONYX_IMAGE_BACKEND" "sdcpp"
  append_env_if_missing "ONYX_SD_BIN" "/opt/onyx/bin/sd"
  append_env_if_missing "ONYX_SD_MODEL" "/opt/onyx/models/sd_turbo-f16-q8_0.gguf"
  append_env_if_missing "ONYX_IMAGE_TIMEOUT" "420"
}

ensure_searx_secret() {
  local secret
  if grep -q 'CHANGE_ME_SEARXNG_SECRET' "${SEARX_SETTINGS_DST}"; then
    secret="$(openssl rand -hex 32)"
    sed -i "s/CHANGE_ME_SEARXNG_SECRET/${secret}/" "${SEARX_SETTINGS_DST}"
    log "смених SearXNG secret_key с локален случаен ключ"
  else
    log "SearXNG secret_key вече е зададен"
  fi
}

apply_audit_migration() {
  log "прилагам 002_tool_audit.sql"
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" exec -T onyx-postgres \
    psql -U onyx -d onyx -v ON_ERROR_STOP=1 <"${OPT_ROOT}/core/migrations/002_tool_audit.sql"
}

start_searxng() {
  log "стартирам onyx-searxng на 127.0.0.1:8888"
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d onyx-searxng
  local attempt
  for attempt in $(seq 1 40); do
    if curl -fsS "http://127.0.0.1:8888/search?q=onyx&format=json" >/dev/null 2>&1; then
      log "SearXNG JSON отговаря (опит ${attempt})"
      return
    fi
    sleep 2
  done
  die "onyx-searxng не върна JSON на 127.0.0.1:8888"
}

install_python_tools() {
  log "инсталирам Playwright, Chromium и Pillow в /opt/onyx/.venv"
  if [[ ! -x "${OPT_ROOT}/.venv/bin/python" ]]; then
    python3.12 -m venv "${OPT_ROOT}/.venv"
  fi
  "${OPT_ROOT}/.venv/bin/pip" install --upgrade pip
  "${OPT_ROOT}/.venv/bin/pip" install -r "${OPT_ROOT}/requirements.txt"
  "${OPT_ROOT}/.venv/bin/playwright" install --with-deps chromium
}

build_sandbox() {
  log "строя image onyx-sandbox:latest"
  docker build -t onyx-sandbox:latest "${OPT_ROOT}/sandbox"
}

prepare_local_sd() {
  log "подготвям optional local stable-diffusion.cpp CLI"
  if [[ -x "${OPT_ROOT}/bin/sd" ]]; then
    log "sd CLI вече е наличен"
    return
  fi
  if command -v sd >/dev/null 2>&1; then
    install -m 0755 "$(command -v sd)" "${OPT_ROOT}/bin/sd"
    log "копирах съществуващ sd CLI"
    return
  fi
  log "sd CLI липсва — рисуването се инсталира с scripts/stage22-media.sh, обработката на снимки работи и без него"
}

restart_core() {
  log "рестартирам onyx-core.service"
  systemctl restart onyx-core
  local attempt
  for attempt in $(seq 1 40); do
    if curl -fsS "http://127.0.0.1:8000/api/health" >/dev/null 2>&1; then
      log "onyx-core отговаря след Stage 4 (опит ${attempt})"
      return
    fi
    sleep 1
  done
  systemctl --no-pager --full status onyx-core || true
  die "onyx-core не стартира след Stage 4 setup"
}

main() {
  need_root
  require_ubuntu_2404
  require_stage3

  log "старт на Stage 4 setup от ${ONYX_SRC}"
  sync_runtime_files
  ensure_stage4_env
  ensure_searx_secret
  apply_audit_migration
  start_searxng
  install_python_tools
  build_sandbox
  prepare_local_sd
  restart_core

  log "Stage 4 setup завърши. Следва: sudo bash ${SCRIPT_DIR}/stage4-verify.sh"
}

main "$@"

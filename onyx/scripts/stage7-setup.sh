#!/usr/bin/env bash
# Onyx 7.3 Stage 7 setup — local voice, Piper, faster-whisper, self-hosted LiveKit.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ONYX_SRC="$(cd "${SCRIPT_DIR}/.." && pwd)"
OPT_ROOT="/opt/onyx"
ENV_FILE="${OPT_ROOT}/.env"
COMPOSE_FILE="${OPT_ROOT}/docker-compose.yml"
VOICE_DIR="${OPT_ROOT}/models/voice"

log() {
  printf '[onyx-stage7] %s\n' "$*"
}

die() {
  printf '[onyx-stage7] ERROR: %s\n' "$*" >&2
  exit 1
}

need_root() {
  if [[ "${EUID}" -ne 0 ]]; then
    die "пусни скрипта като root: sudo bash ${SCRIPT_DIR}/stage7-setup.sh"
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

require_stage6() {
  [[ -f "${ENV_FILE}" ]] || die "липсва ${ENV_FILE} — първо пусни Stage 2–6"
  systemctl is-active --quiet onyx-core || die "onyx-core.service не е active"
  [[ -f "${OPT_ROOT}/studio/dist/index.html" ]] || die "липсва Studio dist — първо пусни Stage 6"
}

sync_runtime_files() {
  log "синхронизирам Stage 7 файлове в ${OPT_ROOT}"
  install -d -m 0755 \
    "${OPT_ROOT}/core" \
    "${OPT_ROOT}/scripts" \
    "${OPT_ROOT}/studio" \
    "${OPT_ROOT}/systemd" \
    "${VOICE_DIR}" \
    "${OPT_ROOT}/workspace/voice"
  cp -a "${ONYX_SRC}/core/." "${OPT_ROOT}/core/"
  cp -a "${ONYX_SRC}/requirements.txt" "${OPT_ROOT}/requirements.txt"
  cp -a "${ONYX_SRC}/docker-compose.yml" "${COMPOSE_FILE}"
  cp -a "${ONYX_SRC}/Caddyfile" "${OPT_ROOT}/Caddyfile"
  cp -a "${ONYX_SRC}/livekit.yaml" "${OPT_ROOT}/livekit.yaml"
  cp -a "${ONYX_SRC}/scripts/stage7-setup.sh" "${OPT_ROOT}/scripts/stage7-setup.sh"
  cp -a "${ONYX_SRC}/scripts/stage7-verify.sh" "${OPT_ROOT}/scripts/stage7-verify.sh"
  cp -a "${ONYX_SRC}/systemd/onyx-voice.service" "${OPT_ROOT}/systemd/onyx-voice.service"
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

ensure_stage7_env() {
  append_env_if_missing "ONYX_VOICE_DIR" "${VOICE_DIR}"
  append_env_if_missing "ONYX_FFMPEG_BIN" "ffmpeg"
  append_env_if_missing "ONYX_WHISPER_MODEL" "small"
  append_env_if_missing "ONYX_WHISPER_COMPUTE" "int8"
  append_env_if_missing "ONYX_WHISPER_THREADS" "8"
  append_env_if_missing "ONYX_WHISPER_LANGUAGE" "bg"
  append_env_if_missing "ONYX_TTS_ENGINE" "piper"
  append_env_if_missing "ONYX_TTS_FALLBACK" "espeak"
  append_env_if_missing "ONYX_PIPER_BIN" "${OPT_ROOT}/.venv/bin/piper"
  # Старата стойност: услугата на systemd не я намира и отговаря с резервния глас.
  sed -i "s|^ONYX_PIPER_BIN=piper\$|ONYX_PIPER_BIN=${OPT_ROOT}/.venv/bin/piper|" "${ENV_FILE}"
  append_env_if_missing "ONYX_PIPER_MODEL" "${VOICE_DIR}/bg_BG-dimitar-medium.onnx"
  append_env_if_missing "ONYX_ESPEAK_BIN" "espeak-ng"
  append_env_if_missing "LIVEKIT_API_KEY" "onyx$(openssl rand -hex 8)"
  append_env_if_missing "LIVEKIT_API_SECRET" "$(openssl rand -hex 24)"
  append_env_if_missing "ONYX_LIVEKIT_HOST" "127.0.0.1"
  append_env_if_missing "ONYX_LIVEKIT_PORT" "7880"
}

write_livekit_runtime_config() {
  set -a
  # shellcheck disable=SC1090,SC1091
  . "${ENV_FILE}"
  set +a
  cat >"${OPT_ROOT}/livekit.yaml" <<EOF
port: 7880
bind_addresses:
  - "127.0.0.1"
rtc:
  tcp_port: 7881
  port_range_start: 50000
  port_range_end: 50100
  use_external_ip: true
keys:
  ${LIVEKIT_API_KEY}: ${LIVEKIT_API_SECRET}
logging:
  level: info
EOF
}

install_system_packages() {
  log "инсталирам ffmpeg и espeak-ng"
  apt-get update
  apt-get install -y ffmpeg espeak-ng
}

open_livekit_ports() {
  log "отварям UFW за LiveKit RTC"
  ufw allow 7881/tcp
  ufw allow 50000:50100/udp
}

install_python_deps() {
  log "инсталирам faster-whisper, piper-tts>=1.3.0, requests>=2.32.0, onnxruntime и livekit"
  if [[ ! -x "${OPT_ROOT}/.venv/bin/python" ]]; then
    python3.12 -m venv "${OPT_ROOT}/.venv"
  fi
  "${OPT_ROOT}/.venv/bin/pip" install --upgrade pip
  "${OPT_ROOT}/.venv/bin/pip" install -r "${OPT_ROOT}/requirements.txt"
}

download_voice_models() {
  log "свалям локалния Piper български глас"
  local base="https://huggingface.co/rhasspy/piper-voices/resolve/main/bg/bg_BG/dimitar/medium"
  if [[ ! -f "${VOICE_DIR}/bg_BG-dimitar-medium.onnx" ]]; then
    curl -fsSL "${base}/bg_BG-dimitar-medium.onnx" -o "${VOICE_DIR}/bg_BG-dimitar-medium.onnx"
  fi
  if [[ ! -f "${VOICE_DIR}/bg_BG-dimitar-medium.onnx.json" ]]; then
    curl -fsSL "${base}/bg_BG-dimitar-medium.onnx.json" -o "${VOICE_DIR}/bg_BG-dimitar-medium.onnx.json"
  fi
  log "подготвям faster-whisper модел в ${VOICE_DIR}/whisper"
  install -d -m 0755 "${VOICE_DIR}/whisper"
  set -a
  # shellcheck disable=SC1090,SC1091
  . "${ENV_FILE}"
  set +a
  ONYX_WHISPER_MODEL="${ONYX_WHISPER_MODEL:-small}" "${OPT_ROOT}/.venv/bin/python" - <<'PY'
from faster_whisper import WhisperModel
import os
model = os.environ.get("ONYX_WHISPER_MODEL", "small")
WhisperModel(model, device="cpu", compute_type="int8", cpu_threads=8, download_root="/opt/onyx/models/voice/whisper")
print(f"whisper model ready: {model}")
PY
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
  log "престроявам Studio dist"
  install_node_if_needed
  (cd "${OPT_ROOT}/studio" && npm install && npm run build)
  [[ -f "${OPT_ROOT}/studio/dist/index.html" ]] || die "studio build не създаде dist/index.html"
}

start_livekit() {
  log "пускам self-hosted onyx-livekit"
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d onyx-livekit
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d onyx-caddy
}

restart_core() {
  log "рестартирам onyx-core.service"
  systemctl restart onyx-core
  local attempt
  for attempt in $(seq 1 40); do
    if curl -fsS "http://127.0.0.1:8000/api/health" >/dev/null 2>&1; then
      log "onyx-core отговаря след Stage 7 (опит ${attempt})"
      return
    fi
    sleep 1
  done
  systemctl --no-pager --full status onyx-core || true
  die "onyx-core не стартира след Stage 7 setup"
}

start_voice_worker() {
  install -m 0644 "${OPT_ROOT}/systemd/onyx-voice.service" /etc/systemd/system/onyx-voice.service
  systemctl daemon-reload
  systemctl enable --now onyx-voice.service
}

main() {
  need_root
  require_ubuntu_2404
  require_stage6

  log "старт на Stage 7 setup от ${ONYX_SRC}"
  sync_runtime_files
  ensure_stage7_env
  write_livekit_runtime_config
  install_system_packages
  open_livekit_ports
  install_python_deps
  download_voice_models
  build_studio
  start_livekit
  restart_core
  start_voice_worker

  log "Stage 7 setup завърши. Следва: sudo bash ${SCRIPT_DIR}/stage7-verify.sh"
}

main "$@"

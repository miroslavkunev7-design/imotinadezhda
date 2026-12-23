#!/usr/bin/env bash
# Onyx 7.3, Module 7: what speech, live calls and translation need on the server. Safe to run again.
# Run it after the new code is in /opt/onyx. It downloads once; at run time nothing goes to the network.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OPT_ROOT="${ONYX_ROOT:-/opt/onyx}"
ENV_FILE="${OPT_ROOT}/.env"
PYTHON="${OPT_ROOT}/.venv/bin/python"
API_URL="${ONYX_API_URL:-http://127.0.0.1:8000}"
UNIT_DIR="${ONYX_UNIT_DIR:-/etc/systemd/system}"
WAIT_SECONDS="${ONYX_WAIT_SECONDS:-60}"
VOICE_URL="https://huggingface.co/rhasspy/piper-voices/resolve/main/bg/bg_BG/dimitar/medium"
EN_VOICE_URL="https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium"

log() { printf '[onyx-voice] %s\n' "$*"; }
die() { printf '[onyx-voice] ГРЕШКА: %s\n' "$*" >&2; exit 1; }

env_value() { sed -n "s|^$1=||p" "${ENV_FILE}" | tail -n 1; }

set_if_missing() {
  if grep -q "^$1=" "${ENV_FILE}"; then return; fi
  printf '%s=%s\n' "$1" "$2" >>"${ENV_FILE}"
  log "добавих настройката $1"
}

install_programs() {
  log "инсталирам програмите за звук, PDF и четене на сканирани документи"
  apt-get update -q
  apt-get install -y -q ffmpeg espeak-ng poppler-utils \
    tesseract-ocr tesseract-ocr-bul tesseract-ocr-eng tesseract-ocr-deu tesseract-ocr-nld tesseract-ocr-fra \
    libpango-1.0-0 libpangocairo-1.0-0 libgdk-pixbuf-2.0-0 fonts-dejavu-core fonts-liberation
  log "инсталирам библиотеките за глас и разговори"
  "${PYTHON}" -m pip install -q -r "${OPT_ROOT}/requirements.txt"
}

fix_settings() {
  # Услугата на systemd не вижда програмите на средата, затова пътят е пълен.
  if [[ "$(env_value ONYX_PIPER_BIN)" == "piper" ]]; then
    sed -i "s|^ONYX_PIPER_BIN=piper\$|ONYX_PIPER_BIN=${OPT_ROOT}/.venv/bin/piper|" "${ENV_FILE}"
    log "поправих пътя до гласа: досега услугата не го намираше и отговаряше с резервния глас"
  fi
  set_if_missing ONYX_PIPER_BIN "${OPT_ROOT}/.venv/bin/piper"
  set_if_missing ONYX_VOICE_DIR "${OPT_ROOT}/models/voice"
  set_if_missing ONYX_PIPER_MODEL "${OPT_ROOT}/models/voice/bg_BG-dimitar-medium.onnx"
  set_if_missing ONYX_WHISPER_MODEL small
  set_if_missing ONYX_WHISPER_LANGUAGE bg
  # Повече нишки от това отнемат процесора на модела, който пише отговорите.
  set_if_missing ONYX_WHISPER_THREADS 4
  if [[ -z "$(env_value LIVEKIT_API_KEY)" || -z "$(env_value LIVEKIT_API_SECRET)" ]]; then
    log "липсват ключовете за разговорите. Пусни първо stage7-setup.sh, той ги създава и настройва сървъра за тях"
  fi
}

fetch() {
  if [[ -s "$2" ]]; then return; fi
  log "свалям $(basename "$2")"
  curl -fsSL --retry 3 "$1" -o "$2.part"
  mv "$2.part" "$2"
}

fetch_models() {
  local voices model
  voices="$(env_value ONYX_VOICE_DIR)"
  model="$(env_value ONYX_WHISPER_MODEL)"
  install -d -m 0755 "${voices}/whisper"
  fetch "${VOICE_URL}/bg_BG-dimitar-medium.onnx.json" "${voices}/bg_BG-dimitar-medium.onnx.json"
  fetch "${VOICE_URL}/bg_BG-dimitar-medium.onnx" "${voices}/bg_BG-dimitar-medium.onnx"
  fetch "${EN_VOICE_URL}/en_US-lessac-medium.onnx.json" "${voices}/en_US-lessac-medium.onnx.json"
  fetch "${EN_VOICE_URL}/en_US-lessac-medium.onnx" "${voices}/en_US-lessac-medium.onnx"
  if [[ -s "${voices}/whisper/${model}/model.bin" ]] || compgen -G "${voices}/whisper/models--*--faster-whisper-${model}/snapshots/*/model.bin" >/dev/null; then
    log "моделът за разпознаване на реч вече е тук"
    return
  fi
  log "свалям модела за разпознаване на реч (${model}). Това е еднократно"
  "${PYTHON}" -c 'import sys; from faster_whisper import download_model; download_model(sys.argv[1], output_dir=sys.argv[2])' \
    "${model}" "${voices}/whisper/${model}"
}

restart_services() {
  log "рестартирам Onyx и частта за живи разговори"
  install -m 0644 "${SCRIPT_DIR}/../systemd/onyx-voice.service" "${UNIT_DIR}/onyx-voice.service"
  systemctl daemon-reload
  systemctl restart onyx-core
  systemctl enable onyx-voice.service
  systemctl restart onyx-voice.service
}

ask() {
  curl -fsS -m 30 "$@" -H "Authorization: Bearer $(env_value ONYX_API_TOKEN)" 2>/dev/null
}

check() {
  local state="" waited=0 engine
  while [[ "${waited}" -lt "${WAIT_SECONDS}" ]]; do
    state="$(ask "${API_URL}/api/voice/livekit/status" || true)"
    if [[ "$(jq -r '.worker.alive // false' <<<"${state:-null}")" == "true" ]]; then break; fi
    sleep 2
    waited=$((waited + 2))
  done
  [[ -n "${state}" ]] || die "Onyx не отговаря след рестарта. Виж: journalctl -u onyx-core -n 50"
  engine="$(ask "${API_URL}/api/voice/tts" -H 'Content-Type: application/json' -d '{"text":"Здравей, гласът работи."}' | jq -r '.engine // ""' || true)"
  if [[ "$(jq -r '.stt.ready' <<<"${state}")" == "true" ]]; then log "разпознаването на реч е готово"; else log "ВНИМАНИЕ: разпознаването на реч не е готово"; fi
  case "${engine}" in
    piper) log "българският глас е готов" ;;
    "") log "ВНИМАНИЕ: гласът не работи" ;;
    *) log "ВНИМАНИЕ: чува се резервният глас, а не българският" ;;
  esac
  if [[ "$(jq -r '.ready' <<<"${state}")" == "true" ]]; then log "разговорите на живо са готови"; else log "ВНИМАНИЕ: разговорите на живо не са готови. $(jq -r '.reason' <<<"${state}")"; fi
}

main() {
  [[ "${EUID}" -eq 0 ]] || die "пусни го така: sudo bash ${SCRIPT_DIR}/stage22-voice.sh"
  [[ -f "${ENV_FILE}" ]] || die "липсва ${ENV_FILE}. Първо пусни предишните етапи"
  [[ -x "${PYTHON}" ]] || die "липсва средата на Onyx в ${OPT_ROOT}/.venv"
  command -v jq >/dev/null 2>&1 || apt-get install -y -q jq
  install_programs
  fix_settings
  fetch_models
  restart_services
  check
  log "край"
}

main "$@"

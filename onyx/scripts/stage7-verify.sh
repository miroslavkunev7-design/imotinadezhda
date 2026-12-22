#!/usr/bin/env bash
# Onyx 7.3 Stage 7 verification — local STT/TTS, LiveKit token/status, studio voice UI build.

set -euo pipefail

ENV_FILE="/opt/onyx/.env"
API_URL="http://127.0.0.1:8000"
PASS_COUNT=0
FAIL_COUNT=0
REPORT=()

log() {
  printf '[onyx-stage7-verify] %s\n' "$*"
}

record() {
  local status="$1"
  local name="$2"
  local detail="${3:-}"
  if [[ "${status}" == "PASS" ]]; then
    PASS_COUNT=$((PASS_COUNT + 1))
  else
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
  if [[ -n "${detail}" ]]; then
    REPORT+=("${status}  ${name} — ${detail}")
  else
    REPORT+=("${status}  ${name}")
  fi
}

load_env() {
  if [[ ! -f "${ENV_FILE}" ]]; then
    record FAIL "env" "липсва ${ENV_FILE}"
    return 1
  fi
  set -a
  # shellcheck disable=SC1090,SC1091
  . "${ENV_FILE}"
  set +a
  record PASS "env" "${ENV_FILE}"
}

auth_header() {
  printf 'Authorization: Bearer %s' "${ONYX_API_TOKEN}"
}

check_binaries() {
  if command -v ffmpeg >/dev/null 2>&1; then
    record PASS "ffmpeg" "наличен"
  else
    record FAIL "ffmpeg" "липсва"
  fi
  if [[ -f /opt/onyx/models/voice/bg_BG-dimitar-medium.onnx ]]; then
    record PASS "piper model" "bg_BG-dimitar-medium.onnx"
  else
    record FAIL "piper model" "липсва локалният глас"
  fi
}

check_voice_api() {
  local unauth tts token status
  unauth="$(curl -s -o /tmp/onyx-voice-unauth.json -w '%{http_code}' -X POST "${API_URL}/api/voice/tts" \
    -H 'Content-Type: application/json' -d '{"text":"здравей"}')"
  if [[ "${unauth}" == "401" ]]; then
    record PASS "voice auth" "TTS без token връща 401"
  else
    record FAIL "voice auth" "очакван 401, получен ${unauth}"
  fi
  tts="$(curl -fsS "${API_URL}/api/voice/tts" -H 'Content-Type: application/json' -H "$(auth_header)" \
    -d '{"text":"**Здравей**, Миро."}')" || true
  if printf '%s\n' "${tts}" | jq -e '.ok == true and .audio_base64 != null and .engine == "piper"' >/dev/null; then
    record PASS "POST /api/voice/tts" "върна WAV с българския глас"
  elif printf '%s\n' "${tts}" | jq -e '.ok == true and .audio_base64 != null' >/dev/null; then
    record FAIL "POST /api/voice/tts" "чува се резервният глас, а не българският. Провери ONYX_PIPER_BIN и ONYX_PIPER_MODEL"
  else
    record FAIL "POST /api/voice/tts" "няма audio_base64"
  fi
  token="$(curl -fsS "${API_URL}/api/voice/livekit/token" -H 'Content-Type: application/json' -H "$(auth_header)" \
    -d '{}')" || true
  if printf '%s\n' "${token}" | jq -e '.ok == true and .token != null and .room != null' >/dev/null; then
    record PASS "POST /api/voice/livekit/token" "JWT е издаден"
  else
    record FAIL "POST /api/voice/livekit/token" "няма token"
  fi
  status="$(curl -fsS "${API_URL}/api/voice/livekit/status" -H "$(auth_header)")" || true
  if printf '%s\n' "${status}" | jq -e '.ok == true and .cloud == false and .ready == true' >/dev/null; then
    record PASS "GET /api/voice/livekit/status" "разговорите на живо са готови"
  elif printf '%s\n' "${status}" | jq -e '.ok == true and .cloud == false' >/dev/null; then
    record FAIL "GET /api/voice/livekit/status" "$(printf '%s\n' "${status}" | jq -r '.reason')"
  else
    record FAIL "GET /api/voice/livekit/status" "неочакван статус"
  fi
}

check_livekit_runtime() {
  if docker ps --format '{{.Names}}' | grep -qx onyx-livekit; then
    record PASS "onyx-livekit" "контейнерът работи"
  else
    record FAIL "onyx-livekit" "контейнерът не е up"
  fi
  if [[ -f /opt/onyx/studio/dist/index.html ]] && grep -q "Обади се" /opt/onyx/studio/dist/assets/*.js; then
    record PASS "studio voice UI" "Обади се е в build"
  else
    record FAIL "studio voice UI" "липсва гласовият UI в dist"
  fi
}

print_report() {
  local line
  printf '\n======= ONYX STAGE 7 VERIFY =======\n'
  for line in "${REPORT[@]}"; do
    printf '%s\n' "${line}"
  done
  printf '%s\n' '-----------------------------------'
  printf 'PASS=%s  FAIL=%s\n' "${PASS_COUNT}" "${FAIL_COUNT}"
  if [[ "${FAIL_COUNT}" -eq 0 ]]; then
    printf 'RESULT: PASS\n'
    return 0
  fi
  printf 'RESULT: FAIL\n'
  return 1
}

main() {
  log "проверка на Stage 7 voice"
  load_env || true
  check_binaries
  check_voice_api
  check_livekit_runtime
  print_report
}

main "$@"

#!/usr/bin/env bash
# Onyx 7.3 Stage 8 verification — sleep API, watchdog, age encrypt/decrypt.

set -euo pipefail

ENV_FILE="/opt/onyx/.env"
API_URL="http://127.0.0.1:8000"
KEY_FILE="/opt/onyx/ops/backup.key"
PASS_COUNT=0
FAIL_COUNT=0
REPORT=()

log() {
  printf '[onyx-stage8-verify] %s\n' "$*"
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

check_age_roundtrip() {
  if [[ ! -f "${KEY_FILE}" ]]; then
    record FAIL "backup key" "липсва ${KEY_FILE}"
    return
  fi
  local mode
  mode="$(stat -c '%a' "${KEY_FILE}")"
  if [[ "${mode}" == "600" ]]; then
    record PASS "backup key mode" "600"
  else
    record FAIL "backup key mode" "очакван 600, намерен ${mode}"
  fi
  local work
  work="$(mktemp -d /tmp/onyx-age.XXXXXX)"
  printf 'onyx-stage8\n' >"${work}/plain.txt"
  local pubkey
  pubkey="$(age-keygen -y "${KEY_FILE}")"
  age -r "${pubkey}" -o "${work}/plain.txt.age" "${work}/plain.txt"
  age -d -i "${KEY_FILE}" -o "${work}/plain.out" "${work}/plain.txt.age"
  if grep -qx 'onyx-stage8' "${work}/plain.out"; then
    record PASS "age roundtrip" "encrypt/decrypt успешен"
  else
    record FAIL "age roundtrip" "decrypt не върна оригинала"
  fi
  rm -rf "${work}"
}

check_api() {
  local sleep_body watchdog
  sleep_body="$(curl -fsS -X POST "${API_URL}/api/sleep/run" -H "$(auth_header)")" || true
  if printf '%s\n' "${sleep_body}" | jq -e '.ok == true and (.insights|length >= 1)' >/dev/null; then
    record PASS "POST /api/sleep/run" "консолидацията мина"
  else
    record FAIL "POST /api/sleep/run" "неочакван отговор"
  fi
  watchdog="$(curl -fsS "${API_URL}/api/system/watchdog" -H "$(auth_header)")" || true
  if printf '%s\n' "${watchdog}" | jq -e '.ok == true and .report.disk_percent != null' >/dev/null; then
    record PASS "GET /api/system/watchdog" "има отчет"
  else
    record FAIL "GET /api/system/watchdog" "липсва отчет"
  fi
}

check_timers() {
  if systemctl is-enabled --quiet onyx-backup.timer && systemctl is-enabled --quiet onyx-watchdog.timer; then
    record PASS "timers" "backup и watchdog са enabled"
  else
    record FAIL "timers" "липсва enabled timer"
  fi
}

print_report() {
  local line
  printf '\n======= ONYX STAGE 8 VERIFY =======\n'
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
  log "проверка на Stage 8 autonomy"
  load_env || true
  check_age_roundtrip
  check_api
  check_timers
  print_report
}

main "$@"

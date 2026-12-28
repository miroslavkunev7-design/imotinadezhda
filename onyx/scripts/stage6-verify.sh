#!/usr/bin/env bash
# Onyx 7.3 Stage 6 verification — auth cookie, agents, stats, files, studio, Caddy.

set -euo pipefail

ENV_FILE="/opt/onyx/.env"
API_URL="http://127.0.0.1:8000"
PASS_COUNT=0
FAIL_COUNT=0
REPORT=()

log() {
  printf '[onyx-stage6-verify] %s\n' "$*"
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

check_schema() {
  local tables
  tables="$(docker compose --env-file "${ENV_FILE}" -f /opt/onyx/docker-compose.yml exec -T onyx-postgres \
    psql -U "${POSTGRES_USER:-onyx}" -d "${POSTGRES_DB:-onyx}" -Atc "SELECT tablename FROM pg_tables WHERE schemaname='public'")" || true
  if printf '%s\n' "${tables}" | grep -qx "agents"; then
    record PASS "table agents" "налична"
  else
    record FAIL "table agents" "липсва"
  fi
}

check_agents() {
  local listed default_id created custom_id denied
  listed="$(curl -fsS "${API_URL}/api/agents" -H "$(auth_header)")" || true
  default_id="$(printf '%s\n' "${listed}" | jq -r '.agents[] | select(.is_default==true) | .id' | head -n1)"
  if [[ -n "${default_id}" ]]; then
    record PASS "GET /api/agents" "има default агент"
  else
    record FAIL "GET /api/agents" "няма default агент"
    return
  fi
  created="$(curl -fsS "${API_URL}/api/agents" -H 'Content-Type: application/json' -H "$(auth_header)" \
    -d '{"name":"Verify Agent","system_prompt":"Ти си verify агент.","default_mode":"ops"}')" || true
  custom_id="$(printf '%s\n' "${created}" | jq -r '.agent.id // empty')"
  if [[ -n "${custom_id}" ]]; then
    record PASS "POST /api/agents" "създаден ${custom_id}"
  else
    record FAIL "POST /api/agents" "няма id"
  fi
  denied="$(curl -s -o /tmp/onyx-default-delete.json -w '%{http_code}' -X DELETE \
    "${API_URL}/api/agents/${default_id}" -H "$(auth_header)")"
  if [[ "${denied}" == "403" ]]; then
    record PASS "default delete protection" "403"
  else
    record FAIL "default delete protection" "очакван 403, получен ${denied}"
  fi
  if [[ -n "${custom_id}" ]]; then
    curl -fsS -X DELETE "${API_URL}/api/agents/${custom_id}" -H "$(auth_header)" >/dev/null || true
  fi
}

check_stats_and_files() {
  local stats upload traversal
  stats="$(curl -fsS "${API_URL}/api/system/stats" -H "$(auth_header)")" || true
  if printf '%s\n' "${stats}" | jq -e '.ok == true and .cpu_percent != null and .memory != null' >/dev/null; then
    record PASS "GET /api/system/stats" "psutil отговор"
  else
    record FAIL "GET /api/system/stats" "липсва stats"
  fi
  printf 'stage6-verify\n' >/tmp/onyx-stage6-upload.txt
  upload="$(curl -fsS "${API_URL}/api/files/upload" -H "$(auth_header)" \
    -F 'file=@/tmp/onyx-stage6-upload.txt;filename=stage6-upload.txt')" || true
  if printf '%s\n' "${upload}" | jq -e '.ok == true and .path == "uploads/stage6-upload.txt"' >/dev/null; then
    record PASS "file upload" "uploads/stage6-upload.txt"
  else
    record FAIL "file upload" "неочакван отговор"
  fi
  traversal="$(curl -s -o /tmp/onyx-traversal.json -w '%{http_code}' \
    "${API_URL}/api/files/download?path=../etc/passwd" -H "$(auth_header)")"
  if [[ "${traversal}" == "400" ]]; then
    record PASS "path traversal" "блокиран"
  else
    record FAIL "path traversal" "очакван 400, получен ${traversal}"
  fi
}

check_studio_and_caddy() {
  if [[ -f /opt/onyx/studio/dist/index.html ]]; then
    record PASS "studio dist" "index.html е наличен"
  else
    record FAIL "studio dist" "липсва /opt/onyx/studio/dist/index.html"
  fi
  if docker ps --format '{{.Names}}' | grep -qx onyx-caddy; then
    record PASS "caddy container" "onyx-caddy работи"
  else
    record FAIL "caddy container" "onyx-caddy не е up"
  fi
  local http_code
  http_code="$(curl -sk -o /dev/null -w '%{http_code}' https://127.0.0.1/ || true)"
  if [[ "${http_code}" == "200" || "${http_code}" == "308" || "${http_code}" == "301" ]]; then
    record PASS "caddy https" "код ${http_code}"
  else
    record FAIL "caddy https" "код ${http_code}"
  fi
}

print_report() {
  local line
  printf '\n======= ONYX STAGE 6 VERIFY =======\n'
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
  log "проверка на Stage 6 studio"
  load_env || true
  check_schema
  check_agents
  check_stats_and_files
  check_studio_and_caddy
  print_report
}

main "$@"

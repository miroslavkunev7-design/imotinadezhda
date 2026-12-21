#!/usr/bin/env bash
# Onyx 7.3 Stage 5 verification — automations REST, webhook auth, notifications.

set -euo pipefail

ENV_FILE="/opt/onyx/.env"
API_URL="http://127.0.0.1:8000"
PASS_COUNT=0
FAIL_COUNT=0
REPORT=()

log() {
  printf '[onyx-stage5-verify] %s\n' "$*"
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
  local table
  for table in automations automation_runs notifications tool_audit_log; do
    if printf '%s\n' "${tables}" | grep -qx "${table}"; then
      record PASS "table ${table}" "налична"
    else
      record FAIL "table ${table}" "липсва"
    fi
  done
}

check_create_and_run() {
  local created id runs notes
  created="$(curl -fsS "${API_URL}/api/automations" \
    -H 'Content-Type: application/json' \
    -H "$(auth_header)" \
    -d '{"text":"всеки ден в 9 направи кратък оперативен бриф"}')" || true
  printf 'create: %s\n' "${created}"
  id="$(printf '%s\n' "${created}" | jq -r '.automation.id // empty')"
  if [[ -n "${id}" ]]; then
    record PASS "POST /api/automations" "създадена ${id}"
  else
    record FAIL "POST /api/automations" "няма id"
    return
  fi

  local listed
  listed="$(curl -fsS "${API_URL}/api/automations" -H "$(auth_header)")" || true
  if printf '%s\n' "${listed}" | jq -e --arg id "${id}" '.ok == true and ([.automations[].id] | index($id))' >/dev/null; then
    record PASS "GET /api/automations" "автоматизацията е в списъка"
  else
    record FAIL "GET /api/automations" "липсва създадената автоматизация"
  fi

  curl -fsS "${API_URL}/api/automations/${id}/run" -X POST -H "$(auth_header)" >/dev/null || true
  runs="$(curl -fsS "${API_URL}/api/automations/${id}/runs" -H "$(auth_header)")" || true
  if printf '%s\n' "${runs}" | jq -e '.ok == true and (.runs|length > 0)' >/dev/null; then
    record PASS "automation run" "има записан run"
  else
    record FAIL "automation run" "няма runs"
  fi

  notes="$(curl -fsS "${API_URL}/api/notifications" -H "$(auth_header)")" || true
  if printf '%s\n' "${notes}" | jq -e '.ok == true and (.notifications|length > 0)' >/dev/null; then
    record PASS "notifications" "има известие след run"
  else
    record FAIL "notifications" "няма notifications"
  fi
}

check_webhook_auth() {
  local created slug
  created="$(curl -fsS "${API_URL}/api/automations" \
    -H 'Content-Type: application/json' \
    -H "$(auth_header)" \
    -d '{"name":"hook-test","webhook_slug":"hook-test","prompt_template":"кажи готово","trigger_type":"webhook"}')" || true
  slug="$(printf '%s\n' "${created}" | jq -r '.automation.webhook_slug // empty')"
  if [[ -z "${slug}" ]]; then
    record FAIL "webhook create" "няма slug"
    return
  fi
  local unauth
  unauth="$(curl -s -o /tmp/onyx-hook-unauth.json -w '%{http_code}' "${API_URL}/api/hooks/${slug}" \
    -H 'Content-Type: application/json' -d '{"ping":true}')"
  if [[ "${unauth}" == "401" ]]; then
    record PASS "webhook auth" "без подпис връща 401"
  else
    record FAIL "webhook auth" "очакван 401, получен ${unauth}"
  fi
  local ok
  ok="$(curl -s -o /tmp/onyx-hook-ok.json -w '%{http_code}' "${API_URL}/api/hooks/${slug}" \
    -H 'Content-Type: application/json' \
    -H "$(auth_header)" \
    -d '{"ping":true}')"
  if [[ "${ok}" == "200" ]]; then
    record PASS "webhook bearer" "валиден Bearer пуска hook"
  else
    record FAIL "webhook bearer" "очакван 200, получен ${ok}"
  fi
}

print_report() {
  local line
  printf '\n======= ONYX STAGE 5 VERIFY =======\n'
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
  log "проверка на Stage 5 automation"
  load_env || true
  check_schema
  check_create_and_run
  check_webhook_auth
  print_report
}

main "$@"

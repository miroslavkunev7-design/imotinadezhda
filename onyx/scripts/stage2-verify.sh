#!/usr/bin/env bash
# Onyx Stage 2 verification — local Postgres, API, memory search, chat, markdown sync.

set -euo pipefail

ENV_FILE="/opt/onyx/.env"
MEMORY_DIR="/opt/onyx/memory"
API_URL="http://127.0.0.1:8000"
PASS_COUNT=0
FAIL_COUNT=0
REPORT=()

log() {
  printf '[onyx-stage2-verify] %s\n' "$*"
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

check_postgres_bind() {
  local listeners public
  if ! command -v ss >/dev/null 2>&1; then
    record FAIL "postgres bind" "липсва ss"
    return
  fi
  listeners="$(ss -lntH | awk '$4 ~ /:5432$/ { print $4 }')"
  public="$(printf '%s\n' "${listeners}" | grep -Ev '^(127\.0\.0\.1:5432|\[::1\]:5432)$' || true)"
  printf 'postgres listeners: %s\n' "${listeners:-none}"
  if [[ -z "${listeners}" ]]; then
    record FAIL "postgres bind" "порт 5432 не слуша"
  elif [[ -n "${public}" ]]; then
    record FAIL "postgres bind" "слуша публично: ${listeners}"
  else
    record PASS "postgres bind" "само localhost: ${listeners}"
  fi
}

psql_onyx() {
  docker compose --env-file "${ENV_FILE}" -f /opt/onyx/docker-compose.yml exec -T onyx-postgres \
    psql -U "${POSTGRES_USER:-onyx}" -d "${POSTGRES_DB:-onyx}" -v ON_ERROR_STOP=1 "$@"
}

check_schema() {
  local tables embedding indexdef
  if ! tables="$(psql_onyx -Atc "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1")"; then
    record FAIL "schema" "неуспешна заявка към Postgres"
    return
  fi
  printf '%s\n' "${tables}"
  local missing=0
  local table
  for table in sessions messages memories projects decisions preferences; do
    if ! printf '%s\n' "${tables}" | grep -qx "${table}"; then
      missing=1
      record FAIL "table ${table}" "липсва"
    else
      record PASS "table ${table}" "налична"
    fi
  done

  embedding="$(psql_onyx -Atc "SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid WHERE c.relname='memories' AND a.attname='embedding'")"
  if [[ "${embedding}" == "vector(1024)" ]]; then
    record PASS "embedding type" "${embedding}"
  else
    record FAIL "embedding type" "очакван vector(1024), намерен ${embedding:-none}"
  fi

  indexdef="$(psql_onyx -Atc "SELECT indexdef FROM pg_indexes WHERE indexname='memories_embedding_hnsw'")"
  if printf '%s\n' "${indexdef}" | grep -qi 'hnsw' && printf '%s\n' "${indexdef}" | grep -qi 'vector_cosine_ops'; then
    record PASS "hnsw index" "memories_embedding_hnsw"
  else
    record FAIL "hnsw index" "липсва HNSW cosine индекс"
  fi

  if [[ "${missing}" -eq 0 ]]; then
    :
  fi
}

check_service() {
  if systemctl is-active --quiet onyx-core; then
    record PASS "onyx-core.service" "active"
  else
    record FAIL "onyx-core.service" "не е active"
  fi
}

check_health() {
  local body
  if ! body="$(curl -fsS "${API_URL}/api/health")"; then
    record FAIL "GET /api/health" "няма успешен отговор"
    return
  fi
  printf '%s\n' "${body}"
  if printf '%s\n' "${body}" | jq -e '.db == true and .ollama == true' >/dev/null; then
    record PASS "GET /api/health" "DB и Ollama са налични"
  else
    record FAIL "GET /api/health" "DB или Ollama не са здрави"
  fi
}

auth_header() {
  printf 'Authorization: Bearer %s' "${ONYX_API_TOKEN}"
}

check_memory_flow() {
  local add_body search_body chat_body
  add_body="$(curl -fsS "${API_URL}/api/memory/add" \
    -H 'Content-Type: application/json' \
    -H "$(auth_header)" \
    -d "{\"category\":\"preference\",\"importance\":5,\"content\":\"Миро пие кафе сутрин и ползва локална кафемашина в офиса.\"}")" || true
  printf 'memory add: %s\n' "${add_body}"
  if printf '%s\n' "${add_body}" | jq -e '.ok == true' >/dev/null; then
    record PASS "POST /api/memory/add" "записът е приет"
  else
    record FAIL "POST /api/memory/add" "неуспешен запис"
    return
  fi

  search_body="$(curl -fsS --get "${API_URL}/api/memory/search" \
    -H "$(auth_header)" \
    --data-urlencode "q=сутрешно кафе" \
    --data-urlencode "limit=5")" || true
  printf 'memory search: %s\n' "${search_body}"
  if printf '%s\n' "${search_body}" | jq -e '
      .ok == true and (.results|length > 0) and (
        [.results[].content] | join(" ") | test("кафе")
      )
    ' >/dev/null; then
    record PASS "GET /api/memory/search" "синонимното търсене върна кафе спомен"
  else
    record FAIL "GET /api/memory/search" "търсенето не върна очаквания спомен"
  fi

  chat_body="$(curl -fsS "${API_URL}/api/chat" \
    -H 'Content-Type: application/json' \
    -H "$(auth_header)" \
    -d '{"stream":false,"message":"Потвърди на български какъв навик за кафе имам според паметта ти."}')" || true
  printf 'chat: %s\n' "${chat_body}"
  if printf '%s\n' "${chat_body}" | jq -e '.ok == true and (.reply|length > 0)' >/dev/null \
    && printf '%s\n' "${chat_body}" | jq -r '.reply' | grep -qP '[\x{0400}-\x{04FF}]'; then
    record PASS "POST /api/chat" "получен български отговор"
  else
    record FAIL "POST /api/chat" "липсва потвърждение от чата"
  fi
}

check_markdown() {
  local file
  local missing=0
  for file in profile.md projects.md decisions.md; do
    if [[ -s "${MEMORY_DIR}/${file}" ]]; then
      record PASS "markdown ${file}" "${MEMORY_DIR}/${file}"
    else
      missing=1
      record FAIL "markdown ${file}" "липсва или е празен"
    fi
  done
  if [[ "${missing}" -eq 0 ]]; then
    log "markdown файловете са записани атомарно в ${MEMORY_DIR}"
  fi
}

print_report() {
  local line
  printf '\n======= ONYX STAGE 2 VERIFY =======\n'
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
  log "проверка на Stage 2 memory core"
  load_env || true
  check_postgres_bind
  check_schema
  check_service
  check_health
  check_memory_flow
  check_markdown
  print_report
}

main "$@"

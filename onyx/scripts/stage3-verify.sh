#!/usr/bin/env bash
# Onyx Stage 3 verification — deep model, modes, skills, and three Bulgarian routes.

set -euo pipefail

ENV_FILE="/opt/onyx/.env"
API_URL="http://127.0.0.1:8000"
PASS_COUNT=0
FAIL_COUNT=0
REPORT=()

log() {
  printf '[onyx-stage3-verify] %s\n' "$*"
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

check_deep_model() {
  local tags
  if ! tags="$(curl -fsS "http://127.0.0.1:11434/api/tags" | jq -r '.models[]?.name // empty')"; then
    record FAIL "onyx:deep" "Ollama API недостъпен"
    return
  fi
  if printf '%s\n' "${tags}" | grep -Eq '^onyx:deep(:|$)'; then
    record PASS "onyx:deep" "наличен в Ollama"
  else
    record FAIL "onyx:deep" "липсва в ollama list"
  fi
}

check_modes() {
  local body
  if ! body="$(curl -fsS "${API_URL}/api/modes" -H "$(auth_header)")"; then
    record FAIL "GET /api/modes" "заявката се провали"
    return
  fi
  printf '%s\n' "${body}"
  if printf '%s\n' "${body}" | jq -e '
      .ok == true
      and ([.modes[].id] | index("ops"))
      and ([.modes[].id] | index("strategist"))
      and ([.modes[].id] | index("builder"))
    ' >/dev/null; then
    record PASS "GET /api/modes" "ops, strategist, builder"
  else
    record FAIL "GET /api/modes" "липсват очакваните режими"
  fi
}

check_skills() {
  local body
  if ! body="$(curl -fsS "${API_URL}/api/skills" -H "$(auth_header)")"; then
    record FAIL "GET /api/skills" "заявката се провали"
    return
  fi
  printf '%s\n' "${body}"
  if printf '%s\n' "${body}" | jq -e '
      .ok == true
      and ([.skills[].slug] | index("real-estate-strategist"))
      and ([.skills[].slug] | index("creative-ideation"))
      and ([.skills[].slug] | index("code-architect"))
      and ([.skills[].slug] | index("executive-brief"))
    ' >/dev/null; then
    record PASS "GET /api/skills" "четирите стартови умения са заредени"
  else
    record FAIL "GET /api/skills" "липсват стартови умения"
  fi
}

chat_json() {
  local payload="$1"
  curl -fsS "${API_URL}/api/chat" \
    -H 'Content-Type: application/json' \
    -H "$(auth_header)" \
    -d "${payload}"
}

check_fast_route() {
  local body
  body="$(chat_json '{"message":"Кажи накратко какъв е статусът.","mode":"ops","depth":"auto","stream":false}')" || true
  printf 'fast chat: %s\n' "${body}"
  if printf '%s\n' "${body}" | jq -e '.ok == true and .route == "fast" and .model == "onyx:core" and (.reply|length > 0)' >/dev/null; then
    record PASS "fast route" "onyx:core"
  else
    record FAIL "fast route" "очакван fast / onyx:core"
  fi
}

check_strategy_route() {
  local body
  body="$(chat_json '{"message":"Направи стратегия за продажба на апартамент: позициониране, рискове и следващ разговор с клиента.","mode":"strategist","depth":"auto","stream":false}')" || true
  printf 'strategy chat: %s\n' "${body}"
  if printf '%s\n' "${body}" | jq -e '
      .ok == true
      and .route == "deep"
      and .model == "onyx:deep"
      and .mode == "strategist"
      and ([.skills_used[]] | index("real-estate-strategist"))
      and (.reply|length > 0)
    ' >/dev/null; then
    record PASS "strategy route" "onyx:deep + strategist + real-estate-strategist"
  else
    record FAIL "strategy route" "очакван deep strategist с real-estate-strategist"
  fi
}

check_architecture_route() {
  local body
  body="$(chat_json '{"message":"Предложи архитектура и код за локален модул с ясни интерфейси и тестове.","mode":"builder","depth":"auto","stream":false}')" || true
  printf 'architecture chat: %s\n' "${body}"
  if printf '%s\n' "${body}" | jq -e '.ok == true and .mode == "builder" and .route == "deep" and (.reply|length > 0)' >/dev/null; then
    record PASS "architecture route" "builder / deep"
  else
    record FAIL "architecture route" "очакван builder режим"
  fi
}

print_report() {
  local line
  printf '\n======= ONYX STAGE 3 VERIFY =======\n'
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
  log "проверка на Stage 3 cognitive layer"
  load_env || true
  check_deep_model
  check_modes
  check_skills
  check_fast_route
  check_strategy_route
  check_architecture_route
  print_report
}

main "$@"

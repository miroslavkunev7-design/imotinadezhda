#!/usr/bin/env bash
# Onyx Stage 1 verification — checks local services, models, and a real inference test.
# Prints free -h, df -h, and a PASS/FAIL report. Does not change production systems.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OLLAMA_URL="http://127.0.0.1:11434"
PASS_COUNT=0
FAIL_COUNT=0
REPORT=()

log() {
  printf '[onyx-verify] %s\n' "$*"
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

run_privileged() {
  if [[ "${EUID}" -eq 0 ]]; then
    "$@"
  elif command -v sudo >/dev/null 2>&1; then
    sudo -n "$@"
  else
    "$@"
  fi
}

check_ufw() {
  local out
  if ! out="$(run_privileged ufw status verbose 2>/dev/null)"; then
    record FAIL "ufw" "неуспешна проверка (нужен root/sudo)"
    return
  fi
  printf '%s\n' "${out}"
  if printf '%s\n' "${out}" | grep -qi 'Status: active' \
    && printf '%s\n' "${out}" | grep -Eq '(^|[[:space:]])22/tcp' \
    && printf '%s\n' "${out}" | grep -Eq '(^|[[:space:]])80/tcp' \
    && printf '%s\n' "${out}" | grep -Eq '(^|[[:space:]])443/tcp'; then
    record PASS "ufw" "активен; разрешени 22, 80, 443"
  else
    record FAIL "ufw" "очаква се active и правила за 22/80/443"
  fi
}

check_fail2ban() {
  local out
  if ! out="$(run_privileged fail2ban-client status sshd 2>/dev/null)"; then
    record FAIL "fail2ban" "jail sshd не отговаря"
    return
  fi
  printf '%s\n' "${out}"
  if systemctl is-active --quiet fail2ban && printf '%s\n' "${out}" | grep -qi 'Status for the jail: sshd'; then
    record PASS "fail2ban" "услугата е активна, jail sshd работи"
  else
    record FAIL "fail2ban" "очаква се активен fail2ban и jail sshd"
  fi
}

check_docker() {
  if ! command -v docker >/dev/null 2>&1 || ! docker --version >/dev/null 2>&1; then
    record FAIL "docker" "Docker Engine липсва"
    return
  fi
  if docker info >/dev/null 2>&1 || run_privileged docker info >/dev/null 2>&1; then
    record PASS "docker" "$(docker --version); daemon active"
  else
    record FAIL "docker" "$(docker --version); daemon не отговаря"
  fi
}

check_docker_compose() {
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    record PASS "docker compose" "$(docker compose version)"
  else
    record FAIL "docker compose" "Compose plugin липсва"
  fi
}

ollama_listeners() {
  ss -lntH | awk '$4 ~ /:11434$/ { print $4 }'
}

check_ollama() {
  local listeners public
  if ! command -v ollama >/dev/null 2>&1; then
    record FAIL "ollama" "бинарен файл липсва"
    return
  fi
  if ! systemctl is-active --quiet ollama; then
    record FAIL "ollama" "systemd услугата ollama не е active"
    return
  fi
  if ! command -v jq >/dev/null 2>&1; then
    record FAIL "jq" "jq липсва; нужен е за проверката на моделите"
    return
  fi
  if ! curl -fsS "${OLLAMA_URL}/api/tags" >/dev/null 2>&1; then
    record FAIL "ollama" "няма отговор от ${OLLAMA_URL}"
    return
  fi

  if ! command -v ss >/dev/null 2>&1; then
    record FAIL "ollama bind" "липсва ss (iproute2)"
    return
  fi

  listeners="$(ollama_listeners || true)"
  public="$(printf '%s\n' "${listeners}" | grep -Ev '^(127\.0\.0\.1:11434|\[::1\]:11434)$' || true)"

  if [[ -z "${listeners}" ]]; then
    record FAIL "ollama bind" "порт 11434 не слуша"
  elif [[ -n "${public}" ]]; then
    record FAIL "ollama bind" "слуша публично: ${listeners}"
  else
    record PASS "ollama" "услугата е active"
    record PASS "ollama bind" "само localhost: ${listeners}"
  fi
}

model_present() {
  local wanted="$1"
  local tags escaped
  escaped="${wanted//./\\.}"
  tags="$(curl -fsS "${OLLAMA_URL}/api/tags" 2>/dev/null | jq -r '.models[]?.name // empty')" || return 1
  printf '%s\n' "${tags}" | grep -Eq "^${escaped}(:|$)"
}

check_models() {
  local model
  if ! curl -fsS "${OLLAMA_URL}/api/tags" >/dev/null 2>&1; then
    record FAIL "models" "Ollama API недостъпен"
    return
  fi
  if ! command -v jq >/dev/null 2>&1; then
    record FAIL "models" "jq липсва"
    return
  fi

  for model in "onyx:core" "qwen2.5:7b" "bge-m3"; do
    if model_present "${model}"; then
      record PASS "model ${model}" "наличен"
    else
      record FAIL "model ${model}" "липсва в ollama list"
    fi
  done
}

check_bulgarian_prompt() {
  local payload response text
  payload="$(jq -n \
    --arg model "onyx:core" \
    --arg prompt "Отговори на български с едно кратко изречение: кой си ти и за кого работиш?" \
    '{model:$model, prompt:$prompt, stream:false, options:{num_predict:80}}')"

  if ! response="$(curl -fsS "${OLLAMA_URL}/api/generate" -H 'Content-Type: application/json' -d "${payload}" 2>/dev/null)"; then
    record FAIL "onyx:core prompt" "заявката към /api/generate се провали"
    return
  fi

  text="$(printf '%s\n' "${response}" | jq -r '.response // empty')"
  printf 'Onyx отговор:\n%s\n' "${text}"

  if [[ -z "${text}" ]]; then
    record FAIL "onyx:core prompt" "празен отговор"
    return
  fi

  if printf '%s\n' "${text}" | grep -qP '[\x{0400}-\x{04FF}]'; then
    record PASS "onyx:core prompt" "получен български отговор"
  else
    record FAIL "onyx:core prompt" "отговорът не съдържа кирилица"
  fi
}

check_embeddings() {
  local payload response dim
  payload="$(jq -n \
    --arg model "bge-m3" \
    --arg prompt "Локален тест за вграждане на български текст за Onyx." \
    '{model:$model, prompt:$prompt}')"

  if ! response="$(curl -fsS "${OLLAMA_URL}/api/embeddings" -H 'Content-Type: application/json' -d "${payload}" 2>/dev/null)"; then
    # Newer Ollama builds also expose /api/embed with input instead of prompt.
    payload="$(jq -n \
      --arg model "bge-m3" \
      --arg input "Локален тест за вграждане на български текст за Onyx." \
      '{model:$model, input:$input}')"
    if ! response="$(curl -fsS "${OLLAMA_URL}/api/embed" -H 'Content-Type: application/json' -d "${payload}" 2>/dev/null)"; then
      record FAIL "bge-m3 embed" "нито /api/embeddings, нито /api/embed отговориха"
      return
    fi
    dim="$(printf '%s\n' "${response}" | jq -r '(.embeddings[0] // .embedding // []) | length')"
  else
    dim="$(printf '%s\n' "${response}" | jq -r '(.embedding // .embeddings[0] // []) | length')"
  fi

  if [[ "${dim}" =~ ^[0-9]+$ ]] && [[ "${dim}" -gt 0 ]]; then
    record PASS "bge-m3 embed" "вектор с размерност ${dim}"
  else
    record FAIL "bge-m3 embed" "липсва валиден embedding вектор"
  fi
}

print_resources() {
  log "памет"
  free -h
  log "диск"
  df -h
}

print_report() {
  local line
  printf '\n======= ONYX STAGE 1 VERIFY =======\n'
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
  log "проверка от ${SCRIPT_DIR}"
  check_ufw
  check_fail2ban
  check_docker
  check_docker_compose
  check_ollama
  check_models
  check_bulgarian_prompt
  check_embeddings
  print_resources
  print_report
}

main "$@"

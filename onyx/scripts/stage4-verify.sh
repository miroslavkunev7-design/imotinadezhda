#!/usr/bin/env bash
# Onyx / Marshal DOT Stage 4 verification — SearXNG, SSRF, sandbox, audit.

set -euo pipefail

ENV_FILE="/opt/onyx/.env"
API_URL="http://127.0.0.1:8000"
PASS_COUNT=0
FAIL_COUNT=0
REPORT=()

log() {
  printf '[onyx-stage4-verify] %s\n' "$*"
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

check_health_brand() {
  local body
  body="$(curl -fsS "${API_URL}/api/health")" || true
  if printf '%s\n' "${body}" | jq -e '.version == "7.3" and .agent_name == "Onyx 7.3"' >/dev/null; then
    record PASS "health brand" "Onyx 7.3"
  else
    record FAIL "health brand" "липсва version/agent_name 7.3"
  fi
}

check_searxng() {
  local body
  if ! body="$(curl -fsS "http://127.0.0.1:8888/search?q=onyx&format=json")"; then
    record FAIL "SearXNG JSON" "няма отговор от 127.0.0.1:8888"
    return
  fi
  if printf '%s\n' "${body}" | jq -e '.results | type == "array"' >/dev/null; then
    record PASS "SearXNG JSON" "format=json работи локално"
  else
    record FAIL "SearXNG JSON" "неочакван JSON"
  fi
}

check_ssrf_and_extract() {
  local py="/opt/onyx/.venv/bin/python"
  if [[ ! -x "${py}" ]]; then
    py="python3.12"
  fi
  if PYTHONPATH=/opt/onyx "${py}" - <<'PY'
from core.tools.ssrf import SSRFError, assert_safe_url
from core.tools.web_browse import extract_from_html

blocked = [
    "http://127.0.0.1/",
    "http://localhost/",
    "http://10.0.0.1/",
    "http://192.168.1.1/",
    "http://169.254.1.1/",
    "file:///etc/passwd",
]
for url in blocked:
    try:
        assert_safe_url(url)
    except SSRFError:
        continue
    raise SystemExit(f"SSRF не блокира {url}")

html = "<html><head><title>Onyx</title></head><body><h1>Local extract</h1><table><tr><td>A</td></tr></table></body></html>"
extracted = extract_from_html(html)
assert "Local extract" in extracted["text"]
assert extracted["tables"]
print("ssrf+extract ok")
PY
  then
    record PASS "SSRF + extract" "вътрешните адреси са блокирани, HTML extract работи"
  else
    record FAIL "SSRF + extract" "проверката се провали"
  fi
}

check_sandbox() {
  local marker="onyx-stage4-$$"
  if ! docker image inspect onyx-sandbox:latest >/dev/null 2>&1; then
    record FAIL "sandbox image" "липсва onyx-sandbox:latest"
    return
  fi

  local calc
  calc="$(docker run --rm --network none --memory 1g --cpus 2 --pids-limit 64 \
    onyx-sandbox:latest python -c 'print(21*2)')" || true
  if [[ "${calc}" == "42" ]]; then
    record PASS "sandbox python" "21*2=42"
  else
    record FAIL "sandbox python" "неочакван резултат: ${calc}"
  fi

  local tmp
  tmp="$(mktemp -d)"
  chmod 777 "${tmp}"
  if docker run --rm --network none --memory 1g --cpus 2 --pids-limit 64 \
    -v "${tmp}:/work" -w /work onyx-sandbox:latest \
    python -c 'import openpyxl; wb=openpyxl.Workbook(); wb.active["A1"]="onyx"; wb.save("/work/out.xlsx")'; then
    if [[ -f "${tmp}/out.xlsx" ]]; then
      record PASS "sandbox excel" "Excel файлът е създаден без мрежа"
    else
      record FAIL "sandbox excel" "липсва out.xlsx"
    fi
  else
    record FAIL "sandbox excel" "sandbox не създаде Excel"
  fi
  rm -rf "${tmp}"

  if docker run --rm --network none --memory 1g --cpus 2 --pids-limit 64 \
    onyx-sandbox:latest python -c 'import urllib.request; urllib.request.urlopen("https://example.com", timeout=3)' \
    >/dev/null 2>&1; then
    record FAIL "sandbox network" "контейнерът има мрежа"
  else
    record PASS "sandbox network" "--network none блокира изхода"
  fi

  if docker ps -a --format '{{.Names}} {{.Image}}' | grep -q "${marker}"; then
    record FAIL "sandbox leftover" "остана контейнер"
  else
    record PASS "sandbox leftover" "няма leftover контейнери от --rm"
  fi
}

check_audit() {
  local body
  body="$(curl -fsS "${API_URL}/api/tools/run" \
    -H 'Content-Type: application/json' \
    -H "$(auth_header)" \
    -d '{"name":"web_search","arguments":{"query":"onyx local","limit":3}}')" || true
  printf 'tools/run: %s\n' "${body}"
  if [[ -f /opt/onyx/workspace/audit.jsonl ]] && grep -q 'web_search' /opt/onyx/workspace/audit.jsonl; then
    record PASS "audit log" "записът е в audit.jsonl"
  else
    record FAIL "audit log" "липсва audit запис"
  fi
}

print_report() {
  local line
  printf '\n======= ONYX STAGE 4 VERIFY =======\n'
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
  log "проверка на Stage 4 tools"
  load_env || true
  check_health_brand
  check_searxng
  check_ssrf_and_extract
  check_sandbox
  check_audit
  print_report
}

main "$@"

#!/usr/bin/env bash
# Onyx 7.3 Stage 22 — проверка на търсенето, браузъра и четенето на PDF за модул 3 „Търсене и проучване“.
# Не качва код и не пипа живия сайт. Може да се пуска колкото пъти искаш.
#
#   sudo bash scripts/stage22-research.sh          проверява и поправя JSON отговора на търсачката, ако е изключен
#   bash scripts/stage22-research.sh --check       само проверява, нищо не променя

set -euo pipefail

OPT_ROOT="${ONYX_ROOT:-/opt/onyx}"
ENV_FILE="${OPT_ROOT}/.env"
SETTINGS="${OPT_ROOT}/searxng/settings.yml"
CHECK_ONLY=false
[[ "${1:-}" == "--check" ]] && CHECK_ONLY=true
MISSING=0

log() {
  printf '[onyx-stage22-research] %s\n' "$*"
}

missing() {
  log "ЛИПСВА: $*"
  MISSING=$((MISSING + 1))
}

env_value() {
  [[ -r "${ENV_FILE}" ]] || return 0
  sed -n "s/^$1=//p" "${ENV_FILE}" | tail -n 1
}

SEARX_URL="$(env_value ONYX_SEARXNG_URL)"
SEARX_URL="${SEARX_URL:-http://127.0.0.1:8888}"

# Отпечатва „резултати мълчащи-търсачки“ или нищо, когато отговорът не е JSON.
ask_search() {
  curl -s --max-time 30 --get "${SEARX_URL}/search" --data-urlencode "q=$1" --data-urlencode "format=json" 2>/dev/null | python3 -c '
import json, sys
try:
    data = json.load(sys.stdin)
    silent = sorted({str(row[0]) for row in data.get("unresponsive_engines") or [] if row})
    print(len(data.get("results") or []), ",".join(silent) or "-")
except (ValueError, AttributeError):
    pass
'
}

allow_json() {
  [[ -f "${SETTINGS}" ]] || return 1
  if grep -Eq '^[[:space:]]*-[[:space:]]*json[[:space:]]*$' "${SETTINGS}"; then
    return 1
  fi
  if ! grep -Eq '^[[:space:]]*formats:[[:space:]]*$' "${SETTINGS}"; then
    log "в ${SETTINGS} няма списък formats. Добави ръчно „json“ под search, formats."
    return 1
  fi
  log "разрешавам JSON отговор в ${SETTINGS} (копие: ${SETTINGS}.bak)"
  cp -a "${SETTINGS}" "${SETTINGS}.bak"
  sed -i -E '0,/^([[:space:]]*)formats:[[:space:]]*$/s//\1formats:\n\1  - json/' "${SETTINGS}"
  docker compose -f "${OPT_ROOT}/docker-compose.yml" up -d onyx-searxng >/dev/null
  docker restart onyx-searxng >/dev/null
  sleep 10
}

check_search() {
  local answer
  answer="$(ask_search "лихви ипотечни кредити" || true)"
  if [[ -z "${answer}" && "${CHECK_ONLY}" == false ]] && allow_json; then
    answer="$(ask_search "лихви ипотечни кредити" || true)"
  fi
  if [[ -z "${answer}" ]]; then
    missing "търсачката на ${SEARX_URL} не отговаря с JSON. Виж: docker logs --tail 50 onyx-searxng"
    return
  fi
  log "търсачката отговаря: ${answer%% *} резултата, мълчат: ${answer#* }"
  if [[ "${answer%% *}" == 0 ]]; then
    missing "търсачката работи, но не даде нито един резултат. Външните търсачки вероятно спират този сървър."
  fi
}

check_browser() {
  local chromium
  chromium="$(env_value ONYX_CHROMIUM_PATH)"
  if [[ -n "${chromium}" && -x "${chromium}" ]] || compgen -G "${PLAYWRIGHT_BROWSERS_PATH:-${HOME:-/root}/.cache/ms-playwright}/chromium*" >/dev/null; then
    log "собственият браузър е инсталиран"
  else
    missing "собственият браузър. Пусни: sudo bash scripts/setup-local-computer.sh"
  fi
}

check_pdf() {
  local python="${OPT_ROOT}/.venv/bin/python"
  [[ -x "${python}" ]] || python=python3
  if "${python}" -c 'import pypdf' 2>/dev/null; then
    log "четенето на PDF с текст работи"
  else
    missing "библиотеката за PDF. Пусни: ${python} -m pip install -r ${OPT_ROOT}/requirements.txt"
  fi
  if command -v pdftoppm >/dev/null 2>&1 && tesseract --list-langs 2>/dev/null | grep -qx bul; then
    log "четенето на сканиран PDF работи"
  else
    missing "poppler-utils и tesseract с български за сканиран PDF. Пусни: sudo bash scripts/stage16-setup.sh"
  fi
}

check_search
check_browser
check_pdf
if [[ "${MISSING}" -gt 0 ]]; then
  log "готово, но липсват ${MISSING} неща от списъка горе"
  exit 1
fi
log "всичко за модул 3 е налице"

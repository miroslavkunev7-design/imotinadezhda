#!/usr/bin/env bash
# Onyx 7.3 Stage 22 — моделите за нивата Basic, Pro, Ultra и UltraCode и настройките за бързина на Ollama.
# Старите onyx:core и onyx:deep не се пипат: докато някое ниво го няма, Onyx отговаря с тях.
# Не пускай на живия сървър преди изричното одобрение на Миро.
#
#   sudo bash scripts/stage22-effort.sh            изтегля, създава, пита всеки модел на български и мери скоростта
#   sudo bash scripts/stage22-effort.sh --check    само казва какво има и какво липсва, нищо не променя
#   sudo bash scripts/stage22-effort.sh --rollback маха новите модели и настройките на Ollama
#
# ONYX_MAX_LOADED_MODELS=3 държи наведнъж и модела за търсене в паметта. С 2 той и помощните се сменят, а моделът на
# разговора остава, защото е с най-дълъг престой.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODELFILES="$(cd "${SCRIPT_DIR}/.." && pwd)/modelfiles"
OLLAMA_URL="${OLLAMA_URL:-http://127.0.0.1:11434}"
OLLAMA_MIN="0.30.5"
ENV_FILE="${ONYX_ROOT:-/opt/onyx}/.env"
DROPIN_DIR="${ONYX_OLLAMA_DROPIN_DIR:-/etc/systemd/system/ollama.service.d}"
DROPIN="${DROPIN_DIR}/onyx-stage22.conf"
MAX_LOADED="${ONYX_MAX_LOADED_MODELS:-2}"
NAMES=(basic pro ultra coder)
declare -A TITLE=([basic]="Basic" [pro]="Pro" [ultra]="Ultra и UltraCode" [coder]="поправките на код в UltraCode")
# Приблизителен размер за изтегляне в GB.
declare -A SIZE=([basic]=5 [pro]=7 [ultra]=17 [coder]=5)
QUESTION="Отговори с две изречения на български: какво трябва да провери купувачът, преди да плати капаро за апартамент?"
CODE_QUESTION="Напиши функция на Python, която събира две числа. Коментарите да са на български."

log() {
  printf '[onyx-effort] %s\n' "$*"
}

die() {
  printf '[onyx-effort] ГРЕШКА: %s\n' "$*" >&2
  exit 1
}

have() {
  ollama list | awk 'NR > 1 { print $1 }' | sed 's/:latest$//' | grep -Fxq "$1"
}

from_file() {
  awk -v key="$2" '$1 == key { print $2; exit } $1 == "PARAMETER" && $2 == key { print $3; exit }' "${MODELFILES}/onyx-$1.Modelfile"
}

# Колкото подава и ядрото: ONYX_NUM_THREAD или всички без две. Друг брой би заредил модела втори път.
threads() {
  local chosen="" cores
  [[ ! -f "${ENV_FILE}" ]] || chosen="$(sed -n 's/^ONYX_NUM_THREAD=//p' "${ENV_FILE}" | tail -n 1 | tr -dc '0-9')"
  cores="$(nproc)"
  if ((${chosen:-0} > 0)); then
    echo "${chosen}"
  else
    echo $((cores > 3 ? cores - 2 : 1))
  fi
}

dropin_text() {
  cat <<TEXT
# Управлява се от onyx/scripts/stage22-effort.sh
[Service]
Environment="OLLAMA_NUM_PARALLEL=1"
Environment="OLLAMA_MAX_LOADED_MODELS=${MAX_LOADED}"
Environment="OLLAMA_KEEP_ALIVE=30m"
Environment="OLLAMA_FLASH_ATTENTION=1"
TEXT
}

require_tools() {
  local version name
  command -v ollama >/dev/null 2>&1 || die "липсва ollama: първо пусни Stage 1"
  command -v jq >/dev/null 2>&1 || die "липсва jq: apt-get install -y jq"
  [[ "${MAX_LOADED}" =~ ^[1-9]$ ]] || die "ONYX_MAX_LOADED_MODELS трябва да е число от 1 до 9"
  version="$(curl -fsS --max-time 10 "${OLLAMA_URL}/api/version" | jq -r .version)" || die "Ollama не отговаря на ${OLLAMA_URL}"
  [[ "$(printf '%s\n%s\n' "${OLLAMA_MIN}" "${version}" | sort -V | head -n 1)" == "${OLLAMA_MIN}" ]] ||
    die "Ollama е ${version}, а моделите искат поне ${OLLAMA_MIN}. Обнови я: curl -fsSL https://ollama.com/install.sh | sh"
  for name in "${NAMES[@]}"; do
    [[ -f "${MODELFILES}/onyx-${name}.Modelfile" ]] || die "липсва ${MODELFILES}/onyx-${name}.Modelfile"
  done
  log "Ollama ${version}, ядра за моделите: $(threads)"
}

# Казва какво има. Връща броя гигабайти, които остават за изтегляне, в NEED.
report() {
  local name base
  NEED=0
  for name in "${NAMES[@]}"; do
    base="$(from_file "${name}" FROM)"
    if have "onyx:${name}"; then
      log "има:    ${TITLE[${name}]}"
    elif have "${base}"; then
      log "липсва: ${TITLE[${name}]} (основата е изтеглена, остава да се създаде)"
    else
      log "липсва: ${TITLE[${name}]} (около ${SIZE[${name}]} GB за изтегляне)"
    fi
    have "${base}" || NEED=$((NEED + SIZE[${name}]))
  done
  if [[ -f "${DROPIN}" && "$(dropin_text)" == "$(<"${DROPIN}")" ]]; then
    log "има:    настройките за бързина"
  else
    log "липсва: настройките за бързина (${DROPIN})"
  fi
}

require_room() {
  local store free
  store="${OLLAMA_MODELS:-/usr/share/ollama}"
  [[ -d "${store}" ]] || store=/
  free="$(df --output=avail -BG "${store}" | tail -n 1 | tr -dc '0-9')"
  log "свободно място ${free} GB, за изтегляне ${NEED} GB"
  ((NEED == 0 || free >= NEED + 3)) || die "мястото не стига: трябват поне $((NEED + 3)) GB"
}

wait_for_ollama() {
  local _attempt
  for _attempt in $(seq 60); do
    curl -fsS --max-time 5 "${OLLAMA_URL}/api/version" >/dev/null 2>&1 && return 0
    sleep 1
  done
  return 1
}

restart_ollama() {
  systemctl daemon-reload
  systemctl restart ollama
  wait_for_ollama || die "Ollama не тръгна след промяната. Виж: journalctl -u ollama -n 50"
}

settings() {
  if [[ -f "${DROPIN}" && "$(dropin_text)" == "$(<"${DROPIN}")" ]]; then
    log "настройките за бързина вече са сложени"
    return
  fi
  log "слагам настройките за бързина и рестартирам Ollama. Започнат отговор в момента ще прекъсне."
  install -d -m 0755 "${DROPIN_DIR}"
  dropin_text >"${DROPIN}"
  restart_ollama
}

# Един въпрос със същите настройки, с които пита и ядрото. Печата скоростта.
ask() {
  local name="$1" text="$2" expected="$3" answer
  # Очакваното се търси с jq: grep не чете кирилица, когато сървърът е с LANG=C.
  answer="$(jq -n --arg model "onyx:${name}" --arg text "${text}" \
    --argjson ctx "$(from_file "${name}" num_ctx)" --argjson threads "$(threads)" \
    '{model:$model, stream:false, think:false, messages:[{role:"user",content:$text}],
      options:{num_predict:120, num_ctx:$ctx, num_thread:$threads}}' |
    curl -fsS --max-time 900 "${OLLAMA_URL}/api/chat" -d @-)" || return 1
  printf '%s\n' "${answer}" | jq -e --arg expected "${expected}" '.message.content | test($expected)' >/dev/null || return 1
  printf '%s\n' "${answer}" | jq -r '
    def speed(count; time): if (time // 0) > 0 then ((count // 0) / (time / 1e9) * 10 | round / 10 | tostring) else "?" end;
    "чете \(speed(.prompt_eval_count; .prompt_eval_duration)) и пише \(speed(.eval_count; .eval_duration)) токена в секунда, зареждане \((.load_duration // 0) / 1e9 | round) сек"'
}

models() {
  local name base speed failed=()
  for name in "${NAMES[@]}"; do
    base="$(from_file "${name}" FROM)"
    if ! have "${base}"; then
      log "изтеглям за ${TITLE[${name}]}: ${base}"
      # Едно неуспешно изтегляне не спира другите нива.
      ollama pull "${base}" || { failed+=("${TITLE[${name}]}"); continue; }
    fi
    log "създавам ${TITLE[${name}]}"
    ollama create "onyx:${name}" -f "${MODELFILES}/onyx-${name}.Modelfile" >/dev/null || failed+=("${TITLE[${name}]}")
  done
  for name in "${NAMES[@]}"; do
    have "onyx:${name}" || continue
    if [[ "${name}" == coder ]]; then
      speed="$(ask "${name}" "${CODE_QUESTION}" 'def ')" || speed=""
    else
      speed="$(ask "${name}" "${QUESTION}" '\p{Cyrillic}')" || speed=""
    fi
    if [[ -n "${speed}" ]]; then
      log "${TITLE[${name}]}: отговори правилно, ${speed}"
    else
      log "${TITLE[${name}]}: не отговори както трябва"
      failed+=("${TITLE[${name}]}")
    fi
  done
  if ((${#failed[@]})); then
    die "не са готови: $(printf '%s, ' "${failed[@]}" | sed 's/, $//'). Onyx ще отговаря с най-доброто, което е налично. Пусни скрипта пак."
  fi
  log "готово. Onyx вижда новите модели до минута, без рестарт. Времена по нива: /opt/onyx/.venv/bin/python scripts/bench.py"
}

rollback() {
  local name
  for name in basic pro ultra; do
    ! have "onyx:${name}" || ollama rm "onyx:${name}"
  done
  if [[ -f "${DROPIN}" ]]; then
    rm -f "${DROPIN}"
    restart_ollama
  fi
  log "върнах старото: Onyx отговаря с onyx:core и onyx:deep. Изтеглените основи остават, виждат се с: ollama list"
}

[[ "${EUID}" -eq 0 || -n "${ONYX_OLLAMA_DROPIN_DIR:-}" ]] || die "пусни като root: sudo bash scripts/stage22-effort.sh"
case "${1:-}" in
  --check)
    require_tools
    report
    require_room
    ;;
  --rollback)
    require_tools
    rollback
    ;;
  "")
    require_tools
    report
    require_room
    settings
    models
    ;;
  *) die "непозната опция $1" ;;
esac

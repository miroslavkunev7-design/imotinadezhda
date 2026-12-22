#!/usr/bin/env bash
# Onyx 7.3 Stage 15 — сменя мозъка (onyx:core и onyx:deep) с моделите от models/*.Modelfile.
# Старите модели остават на диска за връщане назад, докато не се пусне --forget.
# Не пускай на живия сървър преди изричното одобрение на Миро.
#
#   sudo bash scripts/stage15-model.sh            сменя и мери скоростта преди и след
#   sudo bash scripts/stage15-model.sh --check    само проверява, нищо не променя
#   sudo bash scripts/stage15-model.sh --rollback връща предишните модели
#   sudo bash scripts/stage15-model.sh --forget   маха предишните, за да освободи място

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODELFILES="$(cd "${SCRIPT_DIR}/.." && pwd)/models"
OLLAMA_URL="${OLLAMA_URL:-http://127.0.0.1:11434}"
OLLAMA_MIN="0.30.5"
NEED_GB=20
NAMES=(core deep)
SUFFIX="before-stage15"
QUESTION="Обясни с няколко изречения какво трябва да провери купувачът, преди да плати капаро за апартамент."

log() {
  printf '[onyx-model] %s\n' "$*"
}

die() {
  printf '[onyx-model] ERROR: %s\n' "$*" >&2
  exit 1
}

have() {
  ollama list | awk 'NR > 1 { print $1 }' | grep -Fxq "$1"
}

base_of() {
  awk '$1 == "FROM" { print $2; exit }' "${MODELFILES}/onyx-$1.Modelfile"
}

bases() {
  local name
  for name in "${NAMES[@]}"; do base_of "${name}"; done | sort -u
}

check() {
  local name version store free base
  command -v ollama >/dev/null 2>&1 || die "липсва ollama"
  command -v jq >/dev/null 2>&1 || die "липсва jq: apt-get install -y jq"
  version="$(curl -fsS --max-time 10 "${OLLAMA_URL}/api/version" | jq -r .version)" || die "Ollama не отговаря на ${OLLAMA_URL}"
  [[ "$(printf '%s\n%s\n' "${OLLAMA_MIN}" "${version}" | sort -V | head -n 1)" == "${OLLAMA_MIN}" ]] ||
    die "Ollama е ${version}, а моделът иска поне ${OLLAMA_MIN}. Обнови я: curl -fsSL https://ollama.com/install.sh | sh"
  for name in "${NAMES[@]}"; do
    [[ -n "$(base_of "${name}")" ]] || die "липсва ${MODELFILES}/onyx-${name}.Modelfile"
    have "onyx:${name}" || die "липсва onyx:${name}: първо пусни Stage 1 и Stage 3"
  done
  store="${OLLAMA_MODELS:-/usr/share/ollama}"
  [[ -d "${store}" ]] || store=/
  free="$(df --output=avail -BG "${store}" | tail -n 1 | tr -dc '0-9')"
  for base in $(bases); do
    have "${base}" || ((free >= NEED_GB)) || die "трябват поне ${NEED_GB} GB свободно място, има ${free} GB"
  done
  log "Ollama ${version}, свободно място ${free} GB, нови модели: $(bases | tr '\n' ' ')"
}

# Един и същ въпрос, без мислене на глас. Печата думи (токени) в секунда и отговора.
measure() {
  local answer
  answer="$(jq -n --arg model "$1" --arg text "${QUESTION}" \
    '{model:$model, stream:false, think:false, messages:[{role:"user",content:$text}], options:{num_predict:120}}' |
    curl -fsS --max-time 900 "${OLLAMA_URL}/api/chat" -d @-)" || return 1
  printf '%s\n' "${answer}" | jq -r '.message.content' | grep -q '[а-яА-Я]' || return 1
  printf '%s\n' "${answer}" | jq -r '"\((.eval_count / (.eval_duration / 1e9)) * 10 | round / 10)"'
}

restore() {
  local name
  for name in "${NAMES[@]}"; do
    have "onyx:${name}-${SUFFIX}" || die "няма запазен onyx:${name}-${SUFFIX}"
  done
  for name in "${NAMES[@]}"; do
    ollama cp "onyx:${name}-${SUFFIX}" "onyx:${name}"
  done
  log "върнах предишните модели"
}

undo() {
  trap - EXIT
  log "смяната спря по средата, връщам предишните модели"
  restore
  exit 1
}

swap() {
  local name base before after
  for base in $(bases); do
    log "изтеглям ${base}"
    ollama pull "${base}"
  done
  for name in "${NAMES[@]}"; do
    # При второ пускане копието вече е на истинския стар модел и не се презаписва.
    have "onyx:${name}-${SUFFIX}" || ollama cp "onyx:${name}" "onyx:${name}-${SUFFIX}"
  done
  before="$(measure "onyx:core-${SUFFIX}")" || before="няма отговор"
  trap undo EXIT
  for name in "${NAMES[@]}"; do
    ollama create "onyx:${name}" -f "${MODELFILES}/onyx-${name}.Modelfile"
  done
  for name in "${NAMES[@]}"; do
    after="$(measure "onyx:${name}")" || die "onyx:${name} не отговори на български"
    log "onyx:${name}: ${after} токена в секунда"
  done
  trap - EXIT
  log "предишният onyx:core: ${before} токена в секунда"
  log "готово. Връщане назад: sudo bash scripts/stage15-model.sh --rollback"
}

forget() {
  local name
  for name in "${NAMES[@]}"; do
    ! have "onyx:${name}-${SUFFIX}" || ollama rm "onyx:${name}-${SUFFIX}"
  done
  log "махнах запазените предишни модели. Изтеглените основи се виждат с: ollama list"
}

[[ "${EUID}" -eq 0 ]] || die "пусни като root: sudo bash scripts/stage15-model.sh"
case "${1:-}" in
  --check) check ;;
  --rollback) restore ;;
  --forget) forget ;;
  "") check && swap ;;
  *) die "непозната опция $1" ;;
esac

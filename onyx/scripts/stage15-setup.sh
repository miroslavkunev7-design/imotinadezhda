#!/usr/bin/env bash
# Onyx 7.3 Stage 15 — качва кода и Studio с копие за връщане назад.
# Не пускай на живия сървър преди изричното одобрение на Миро.
#
#   sudo bash scripts/stage15-setup.sh            качва
#   sudo bash scripts/stage15-setup.sh --check    само проверява, нищо не променя
#   sudo bash scripts/stage15-setup.sh --rollback връща версията отпреди Stage 15

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ONYX_SRC="$(cd "${SCRIPT_DIR}/.." && pwd)"
OPT_ROOT="${ONYX_ROOT:-/opt/onyx}"
KEEP="${OPT_ROOT}/backups/before-stage15"
COPY="${KEEP}"
BUILD="${OPT_ROOT}/backups/stage15-build"
API="http://127.0.0.1:8000"
SERVICE="${ONYX_SERVICE:-onyx-core}"
# Тези файлове ги няма в Git. Качването не бива да ги пипа.
LIVE_ONLY=(models/onyx-brain.txt studio/public/brand studio/public/avatars)

log() {
  printf '[onyx-stage15] %s\n' "$*"
}

die() {
  printf '[onyx-stage15] ERROR: %s\n' "$*" >&2
  exit 1
}

count_files() {
  find "$1" -type f 2>/dev/null | wc -l
}

live_only_state() {
  local item
  for item in "${LIVE_ONLY[@]}"; do
    printf '%s=%s\n' "${item}" "$(count_files "${OPT_ROOT}/${item}")"
  done
}

check() {
  [[ -d "${OPT_ROOT}/core" ]] || die "липсва ${OPT_ROOT}/core"
  [[ -f "${OPT_ROOT}/.env" ]] || die "липсва ${OPT_ROOT}/.env"
  [[ -x "${OPT_ROOT}/.venv/bin/python" ]] || die "липсва ${OPT_ROOT}/.venv"
  command -v npm >/dev/null 2>&1 || die "липсва npm"
  command -v rsync >/dev/null 2>&1 || die "липсва rsync: apt-get install -y rsync"
  local free
  free="$(df --output=avail -BM "${OPT_ROOT}" | tail -n 1 | tr -dc '0-9')"
  ((free > 2048)) || die "трябват поне 2 GB свободно място, има ${free} MB"
  log "файлове, които съществуват само на сървъра:"
  live_only_state
}

backup() {
  local copy="${COPY}"
  # Копието получава името си чак когато е цяло, за да не се върне някога половин версия.
  rm -rf "${copy}.part"
  install -d -m 0700 "${copy}.part"
  cp -a "${OPT_ROOT}/core" "${copy}.part/core"
  rsync -a --exclude node_modules "${OPT_ROOT}/studio/" "${copy}.part/studio/"
  [[ ! -f "${OPT_ROOT}/requirements.txt" ]] || cp -a "${OPT_ROOT}/requirements.txt" "${copy}.part/requirements.txt"
  [[ ! -d "${OPT_ROOT}/skills" ]] || cp -a "${OPT_ROOT}/skills" "${copy}.part/skills"
  [[ ! -e "${copy}" ]] || mv "${copy}" "${copy}-$(date +%Y%m%d-%H%M%S)"
  mv "${copy}.part" "${copy}"
  log "копие: ${copy}"
}

wait_for_api() {
  local attempt
  for attempt in $(seq 60); do
    if curl -fsS --max-time 5 "${API}/api/health" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}

restore() {
  local copy="$1" item
  local images=()
  [[ -d "${copy}/core" ]] || die "няма копие в ${copy}"
  # Лого и аватари, добавени след копието, остават.
  for item in brand avatars; do
    images+=(--exclude "/public/${item}" --exclude "/dist/${item}")
  done
  rsync -a --delete "${copy}/core/" "${OPT_ROOT}/core/" &&
    rsync -a --delete --exclude node_modules "${images[@]}" "${copy}/studio/" "${OPT_ROOT}/studio/" &&
    systemctl restart "${SERVICE}" ||
    die "връщането спря по средата. Старата версия е в ${copy}, пусни скрипта с --rollback, щом причината е отстранена"
  wait_for_api || die "услугата не тръгна и след връщането: journalctl -u ${SERVICE} -n 80"
  # Новите таблици остават. Старият код не ги чете и не му пречат.
  log "върнах предишната версия"
}

undo() {
  trap - EXIT
  # Връщането трябва да стигне докрай и при прекъсната връзка или второ Ctrl+C.
  trap '' HUP INT TERM PIPE
  set +e
  log "качването спря по средата, връщам предишната версия"
  # При пълен диск това освобождава място за връщането.
  rm -rf "${BUILD}"
  restore "${COPY}"
  die "качването не успя и работи предишната версия. Причината е по-горе или в journalctl -u ${SERVICE} -n 80"
}

deploy() {
  local before
  [[ "${ONYX_SRC}" != "$(cd "${OPT_ROOT}" && pwd)" ]] || die "пусни скрипта от папката с новия код, а не от ${OPT_ROOT}"
  before="$(live_only_state)"
  if [[ -x "${OPT_ROOT}/ops/backup.sh" ]]; then
    "${OPT_ROOT}/ops/backup.sh" || die "архивът на базата не успя, нищо не е сменено"
  else
    die "липсва ${OPT_ROOT}/ops/backup.sh, а без архив на базата не продължавам"
  fi

  # Studio се строи настрани, за да не остане сайтът празен при грешка.
  trap 'rm -rf "${BUILD}"' EXIT
  rm -rf "${BUILD}"
  install -d "${BUILD}"
  rsync -a --exclude node_modules --exclude dist "${ONYX_SRC}/studio/" "${BUILD}/"
  local item
  for item in brand avatars; do
    if [[ -d "${OPT_ROOT}/studio/public/${item}" ]]; then
      install -d "${BUILD}/public/${item}"
      cp -a "${OPT_ROOT}/studio/public/${item}/." "${BUILD}/public/${item}/"
    fi
  done
  (cd "${BUILD}" && npm ci --no-audit --no-fund && npm run build) || die "Studio не се построи, нищо не е сменено"
  [[ -f "${BUILD}/dist/index.html" ]] || die "липсва ${BUILD}/dist/index.html, нищо не е сменено"

  "${OPT_ROOT}/.venv/bin/pip" install -r "${ONYX_SRC}/requirements.txt" ||
    die "пакетите не се инсталираха, сайтът е със старата версия"
  ONYX_ROOT="${OPT_ROOT}" bash "${ONYX_SRC}/scripts/setup-local-computer.sh" ||
    die "браузърът за компютъра на агентите не се инсталира, сайтът е със старата версия"

  # Ако Stage 15 вече работи, копието отпреди него остава за --rollback, а сегашната версия отива в друго.
  if [[ -f "${OPT_ROOT}/core/migrations/010_agent_isolation.sql" ]]; then
    COPY="${OPT_ROOT}/backups/before-last-deploy"
    rm -rf "${COPY}"
  fi
  trap 'trap - EXIT; rm -rf "${BUILD}" "${COPY}.part"; die "сегашната версия не се копира, сайтът е непроменен. Провери свободното място"' EXIT
  backup
  trap undo EXIT

  rsync -a --exclude __pycache__ "${ONYX_SRC}/core/" "${OPT_ROOT}/core/"
  cp -a "${ONYX_SRC}/requirements.txt" "${OPT_ROOT}/requirements.txt"
  install -d "${OPT_ROOT}/ops" "${OPT_ROOT}/scripts" "${OPT_ROOT}/skills"
  cp -a "${ONYX_SRC}/ops/backup.sh" "${ONYX_SRC}/ops/restore.sh" "${OPT_ROOT}/ops/"
  cp -a "${ONYX_SRC}/scripts/setup-local-computer.sh" "${ONYX_SRC}/scripts/stage15-setup.sh" "${OPT_ROOT}/scripts/"
  rsync -a --delete --exclude node_modules --exclude /public/brand --exclude /public/avatars "${BUILD}/" "${OPT_ROOT}/studio/"

  systemctl restart "${SERVICE}"
  wait_for_api || die "услугата не тръгна"
  trap - EXIT
  rm -rf "${BUILD}"
  [[ "$(live_only_state)" == "${before}" ]] || die "броят на файловете с лого, аватари или мозък се промени. Провери ${KEEP}"
  log "Stage 15 работи. Връщане назад: sudo bash ${OPT_ROOT}/scripts/stage15-setup.sh --rollback"
}

[[ "${EUID}" -eq 0 ]] || die "пусни като root: sudo bash scripts/stage15-setup.sh"
case "${1:-}" in
  --check) check ;;
  --rollback) restore "${KEEP}" ;;
  "") check && deploy ;;
  *) die "непозната опция $1" ;;
esac

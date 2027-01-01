#!/usr/bin/env bash
# Onyx 7.3 Stage 23 — Тед работи с Onyx 7.3: качва Тед на /ted/, входа му към модела и ръцете му.
# Пипа само core/, ted/ и един ред пътища в Caddyfile. Ако нещо не тръгне, връща всичко както е било.
#
#   sudo bash scripts/stage23-ted.sh            качва и проверява
#   sudo bash scripts/stage23-ted.sh --check    само проверява, нищо не променя
#   sudo bash scripts/stage23-ted.sh --rollback връща състоянието преди последното качване

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ONYX_SRC="$(cd "${SCRIPT_DIR}/.." && pwd)"
OPT_ROOT="${ONYX_ROOT:-/opt/onyx}"
CADDYFILE="${OPT_ROOT}/Caddyfile"
CADDY="${ONYX_CADDY_CONTAINER:-onyx-caddy}"
PYTHON="${OPT_ROOT}/.venv/bin/python"
API_URL="${ONYX_API_URL:-http://127.0.0.1:8000}"
BEFORE="${OPT_ROOT}/before-ted"
WAIT_SECONDS="${ONYX_WAIT_SECONDS:-60}"

log() { printf '[onyx-ted] %s\n' "$*"; }
die() { printf '[onyx-ted] ГРЕШКА: %s\n' "$*" >&2; exit 1; }

# Нова папка се слага до старата и чак накрая заема мястото ѝ.
# Викат се в условие, където set -e не важи, затова всяка стъпка казва сама, че не е станала.
place() {
  local from="$1" to="$2"
  rm -rf "${to}.new" "${to}.old"
  # Кодът се слага върху копие на сегашния, за да не изчезне файл, който го има само на сървъра.
  if [[ "${3:-}" == "over" ]]; then
    cp -a "${to}" "${to}.new" && cp -a "${from}/." "${to}.new/" || return 1
  else
    cp -a "${from}" "${to}.new" || return 1
  fi
  find "${to}.new" -name __pycache__ -type d -prune -exec rm -rf {} +
  if [[ -d "${to}" ]]; then
    chown -R --reference="${to}" "${to}.new" || return 1
    mv "${to}" "${to}.old" || return 1
  fi
  mv "${to}.new" "${to}" || return 1
  rm -rf "${to}.old"
}

# Файлът е закачен в контейнера по inode, затова се пише върху него, а не се заменя с нов.
use_caddyfile() {
  cat "$1" >"${CADDYFILE}" || return 1
  if docker exec "${CADDY}" cat /etc/caddy/Caddyfile | cmp -s - "${CADDYFILE}"; then
    docker exec "${CADDY}" caddy reload --force --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1
  else
    docker restart "${CADDY}" >/dev/null
  fi
}

route() {
  if grep -q 'handle /ted/\*' "${CADDYFILE}"; then return; fi
  local fresh
  fresh="$(mktemp)" || return 1
  python3 - "${CADDYFILE}" >"${fresh}" <<'PY' || return 1
import sys
text = open(sys.argv[1], encoding="utf-8").read()
old = "\thandle /api/* {\n\t\treverse_proxy 127.0.0.1:8000\n\t}\n"
if text.count(old) != 1:
    sys.exit("Caddyfile е различен от очакваното")
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
sys.stdout.write(text.replace(old, old + "\tredir /ted /ted/\n\thandle /ted/* {\n\t\treverse_proxy 127.0.0.1:8000\n\t}\n"))
PY
  docker cp -q "${fresh}" "${CADDY}:/tmp/Caddyfile.new" || return 1
  docker exec "${CADDY}" caddy validate --config /tmp/Caddyfile.new --adapter caddyfile >/dev/null 2>&1 || { log "Caddy не прие новите настройки"; return 1; }
  use_caddyfile "${fresh}" || return 1
  rm -f "${fresh}"
  log "адресът /ted/ е отворен"
}

code_of() { curl -s -o /dev/null -m 10 -w '%{http_code}' "$@" || true; }

check() {
  local waited=0
  until [[ "$(code_of "${API_URL}/ted/")" == "200" && "$(code_of "${API_URL}/api/health")" == "200" ]]; do
    if [[ "${waited}" -ge "${WAIT_SECONDS}" ]]; then
      log "Onyx или Тед не отговаря. Виж: journalctl -u onyx-core -n 50"
      return 1
    fi
    sleep 2
    waited=$((waited + 2))
  done
  # Без вход моделът и командите трябва да откажат.
  [[ "$(code_of "${API_URL}/api/v1/dot/status" -H 'X-Onyx-Dot: 1')" == "401" ]] || { log "входът към модела не иска парола"; return 1; }
  [[ "$(code_of -X POST "${API_URL}/api/v1/dot/run" -H 'X-Onyx-Dot: 1' -H 'Content-Type: application/json' -d '{"command":"true"}')" == "401" ]] ||
    { log "входът към командите не иска парола"; return 1; }
  grep -q 'handle /ted/\*' "${CADDYFILE}" || { log "Caddy още не знае за /ted/"; return 1; }
  if docker image inspect onyx-sandbox:latest >/dev/null 2>&1; then log "средата за команди е тук"; else log "ВНИМАНИЕ: липсва средата за команди. Пусни stage22-code.sh"; fi
  log "Тед е на /ted/ и без вход не пуска никого"
}

keep() {
  rm -rf "${BEFORE}.new"
  install -d -m 0700 "${BEFORE}.new"
  cp -a "${OPT_ROOT}/core" "${BEFORE}.new/core"
  [[ ! -d "${OPT_ROOT}/ted" ]] || cp -a "${OPT_ROOT}/ted" "${BEFORE}.new/ted"
  cp -a "${CADDYFILE}" "${BEFORE}.new/Caddyfile"
  rm -rf "${BEFORE}"
  mv "${BEFORE}.new" "${BEFORE}"
}

rollback() {
  [[ -d "${BEFORE}/core" ]] || die "няма запазено предишно състояние"
  place "${BEFORE}/core" "${OPT_ROOT}/core"
  if [[ -d "${BEFORE}/ted" ]]; then place "${BEFORE}/ted" "${OPT_ROOT}/ted"; else rm -rf "${OPT_ROOT}/ted"; fi
  use_caddyfile "${BEFORE}/Caddyfile"
  systemctl restart onyx-core
  log "върнах предишното състояние"
}

# Кодът на сървъра трябва да е този, върху който е правена промяната, или вече новият.
same_base() {
  local name different=()
  while IFS= read -r name; do
    cmp -s "${OPT_ROOT}/${name}" "${ONYX_SRC}/${name}" || different+=("${name}")
  done < <(cd "${OPT_ROOT}" && LC_ALL=C sha256sum -c "${SCRIPT_DIR}/stage23-base.sha256" 2>/dev/null | sed -n 's/: FAILED.*$//p')
  ((${#different[@]} == 0)) && return
  printf "[onyx-ted] различен: %s\n" "${different[@]}"
  [[ "${ONYX_ALLOW_DIFFERENT:-}" == "1" ]] || die "на сървъра има друг код, нищо не е пипнато. Първо трябва да се сравни"
}

deploy() {
  [[ -f "${ONYX_SRC}/ted/index.html" ]] || die "липсва папката ted/ до скриптовете"
  # Новият код се пробва, преди да замени работещия.
  (cd "${ONYX_SRC}" && "${PYTHON}" -B -c 'import core.dot_turn, core.dot_hands') || die "новият код не тръгва в средата на сървъра, нищо не е пипнато"
  same_base
  keep
  log "запазих сегашното състояние в ${BEFORE}"
  if place "${ONYX_SRC}/core" "${OPT_ROOT}/core" over && place "${ONYX_SRC}/ted" "${OPT_ROOT}/ted" &&
    chmod -R a+rX "${OPT_ROOT}/ted" && route && systemctl restart onyx-core && check; then
    log "край. Отвори адреса на Onyx и добави /ted/"
    return
  fi
  log "нещо не тръгна, връщам старото"
  rollback
  exit 1
}

[[ "${EUID}" -eq 0 ]] || die "пусни го така: sudo bash ${SCRIPT_DIR}/stage23-ted.sh"
[[ -d "${OPT_ROOT}/core" && -f "${CADDYFILE}" && -x "${PYTHON}" ]] || die "Onyx 7.3 не е в ${OPT_ROOT}"
case "${1:-}" in
  --check) check ;;
  --rollback) rollback ;;
  "") deploy ;;
  *) die "непозната опция $1" ;;
esac

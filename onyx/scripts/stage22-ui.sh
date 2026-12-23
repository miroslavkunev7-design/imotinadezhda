#!/usr/bin/env bash
# Onyx 7.3 Stage 22, module 5: what the views, the web apps, the map and the drafts in the chat need on the server.
# Safe to run twice. Installs nothing from outside.
set -euo pipefail

OPT_ROOT="${ONYX_ROOT:-/opt/onyx}"
CADDYFILE="${ONYX_CADDYFILE:-${OPT_ROOT}/Caddyfile}"
ENV_FILE="${ONYX_ENV_FILE:-${OPT_ROOT}/.env}"
CONTAINER="${ONYX_CADDY_CONTAINER:-onyx-caddy}"

log() { echo "[екран] $*"; }

protect_frames() {
  if [[ ! -f "${CADDYFILE}" ]]; then
    log "няма ${CADDYFILE}, пропускам защитата на рамката. Самото Студио има същото правило в страницата си."
    return
  fi
  if grep -q "frame-ancestors" "${CADDYFILE}"; then
    log "защитата на рамката с приложенията вече е в Caddyfile."
    return
  fi
  if ! grep -Eq '^[[:space:]]*root \* .*/studio/dist' "${CADDYFILE}"; then
    log "в ${CADDYFILE} не намирам реда със Студиото. Нищо не променям."
    return
  fi
  local changed
  changed="$(mktemp)"
  awk '
    /^[[:space:]]*root \* .*\/studio\/dist/ {
      indent = $0; sub(/root .*/, "", indent)
      print indent "header Content-Security-Policy \"frame-src '"'self'"' blob:; base-uri '"'self'"'; frame-ancestors '"'self'"'\""
      print indent "header X-Content-Type-Options nosniff"
    }
    { print }
  ' "${CADDYFILE}" >"${changed}"
  cp -a "${CADDYFILE}" "${CADDYFILE}.before-stage22"
  # Written in place: the container sees the same file only while it is the same inode.
  cat "${changed}" >"${CADDYFILE}"
  rm -f "${changed}"
  log "добавих защитата на рамката в Caddyfile (старият е в ${CADDYFILE}.before-stage22)."
  if command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "${CONTAINER}"; then
    if docker exec "${CONTAINER}" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
      docker exec "${CONTAINER}" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
      log "Caddy е презареден."
    else
      cat "${CADDYFILE}.before-stage22" >"${CADDYFILE}"
      log "Caddy не прие промяната, върнах стария файл."
    fi
  else
    log "Caddy не работи в момента. Промяната важи от следващото му пускане."
  fi
}

map_settings() {
  if [[ ! -f "${ENV_FILE}" ]]; then
    log "няма ${ENV_FILE}, картата работи върху собствената основа."
    return
  fi
  if ! grep -q '^ONYX_MAP_TILES_URL=' "${ENV_FILE}"; then
    printf '\nONYX_MAP_TILES_URL=\nONYX_MAP_ATTRIBUTION=\n' >>"${ENV_FILE}"
    log "добавих двете празни настройки за картата в .env."
  fi
  if grep -Eq '^ONYX_MAP_TILES_URL=.+' "${ENV_FILE}"; then
    log "картата ползва адреса от ONYX_MAP_TILES_URL. Браузърът тегли картинките оттам."
  else
    log "картата ползва собствената основа и не пита никого навън."
  fi
}

coder_model() {
  local wanted
  wanted="$(sed -n 's/^ONYX_CODER_MODEL=//p' "${ENV_FILE}" 2>/dev/null | tail -1 || true)"
  wanted="${wanted:-onyx:coder}"
  if ! command -v ollama >/dev/null 2>&1; then
    log "няма ollama тук: уеб приложенията ще кажат, че моделът не отговаря."
  elif ollama list 2>/dev/null | awk '{print $1}' | grep -Eq "^${wanted}(:latest)?$"; then
    log "моделът за код ${wanted} е наличен, уеб приложенията се пишат с него."
  else
    log "моделът за код ${wanted} липсва. Дотогава приложенията се пишат с основния модел. Пусни scripts/stage18-coder-setup.sh."
  fi
}

protect_frames
map_settings
coder_model
log "таблиците за чернови, приложения и форми се създават сами при следващото пускане на onyx-core."
log "старите чернови от canvas.sqlite се преместват в базата при същото пускане; файлът остава като .canvas-moved.sqlite."
log "готово. Рестартирай: systemctl restart onyx-core"

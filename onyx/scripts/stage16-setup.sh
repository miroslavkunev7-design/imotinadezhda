#!/usr/bin/env bash
# Onyx 7.3 Stage 16 — връзка за чата на сайта и четене на снимки и PDF на самия сървър.
# Не пускай на живия сървър преди изричното одобрение на Миро.
#
#   sudo bash scripts/stage16-setup.sh            качва
#   sudo bash scripts/stage16-setup.sh --check    само проверява, нищо не променя
#   sudo bash scripts/stage16-setup.sh --rollback връща последното копие на кода

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OPT_ROOT="${ONYX_ROOT:-/opt/onyx}"
ENV_FILE="${OPT_ROOT}/.env"

log() {
  printf '[onyx-stage16] %s\n' "$*"
}

env_value() {
  sed -n "s/^$1=//p" "${ENV_FILE}" | tail -n 1
}

report() {
  local domain
  domain="$(env_value ONYX_DOMAIN)"
  if [[ -z "${domain}" ]]; then
    log "ONYX_DOMAIN е празен. Сайтът иска домейн с валиден сертификат, иначе няма да се свърже."
  else
    log "ONYX_API_URL за сайта: https://${domain}"
  fi
  if [[ -n "$(env_value ONYX_SITE_TOKEN)" ]]; then
    log "ONYX_API_TOKEN за сайта е стойността на ONYX_SITE_TOKEN в ${ENV_FILE}. Не ползвай главния ключ."
  else
    log "ONYX_SITE_TOKEN още не е създаден."
  fi
  if command -v tesseract >/dev/null 2>&1 && tesseract --list-langs 2>/dev/null | grep -qx bul; then
    log "четенето на български текст от снимки е инсталирано"
  else
    log "липсва tesseract с български език"
  fi
}

if (($# == 0)); then
  apt-get install -y tesseract-ocr tesseract-ocr-bul poppler-utils
  if [[ -z "$(env_value ONYX_SITE_TOKEN)" ]]; then
    token="$(openssl rand -hex 32)"
    if grep -q '^ONYX_SITE_TOKEN=' "${ENV_FILE}"; then
      sed -i "s/^ONYX_SITE_TOKEN=.*/ONYX_SITE_TOKEN=${token}/" "${ENV_FILE}"
    else
      printf '\nONYX_SITE_TOKEN=%s\n' "${token}" >>"${ENV_FILE}"
    fi
  fi
fi

# Кодът, Studio, копието и връщането назад са същите като в Stage 15.
bash "${SCRIPT_DIR}/stage15-setup.sh" "$@"
[[ -f "${ENV_FILE}" ]] && report

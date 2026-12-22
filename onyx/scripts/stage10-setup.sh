#!/usr/bin/env bash
# Onyx 7.3 Stage 10 setup — WeasyPrint, Cyrillic fonts, Studio rebuild.
# Do not run on the live VPS until Miro reviews Stage 10.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ONYX_SRC="$(cd "${SCRIPT_DIR}/.." && pwd)"
OPT_ROOT="/opt/onyx"

log() {
  printf '[onyx-stage10] %s\n' "$*"
}

die() {
  printf '[onyx-stage10] ERROR: %s\n' "$*" >&2
  exit 1
}

need_root() {
  if [[ "${EUID}" -ne 0 ]]; then
    die "пусни скрипта като root: sudo bash ${SCRIPT_DIR}/stage10-setup.sh"
  fi
}

main() {
  need_root
  log "инсталирам WeasyPrint системни зависимости и кирилски шрифтове"
  apt-get update
  apt-get install -y \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libgdk-pixbuf-2.0-0 \
    libffi-dev \
    shared-mime-info \
    fonts-dejavu-core \
    fonts-liberation
  if [[ ! -x "${OPT_ROOT}/.venv/bin/python" ]]; then
    python3.12 -m venv "${OPT_ROOT}/.venv"
  fi
  "${OPT_ROOT}/.venv/bin/pip" install -r "${ONYX_SRC}/requirements.txt"
  cp -a "${ONYX_SRC}/core/." "${OPT_ROOT}/core/"
  log "Stage 10 setup бележка: не пускай този скрипт на живия VPS преди преглед от Миро."
}

main "$@"

#!/usr/bin/env bash
# Idempotent local computer setup for Ubuntu 24.04: Playwright, Chromium, Xvfb.

set -euo pipefail

OPT_ROOT="${ONYX_ROOT:-/opt/onyx}"
VENV="${OPT_ROOT}/.venv"

log() {
  printf '[onyx-computer] %s\n' "$*"
}

if [[ "${EUID}" -eq 0 ]]; then
  apt-get update
  apt-get install -y xvfb fonts-liberation libnss3 libatk-bridge2.0-0 libgtk-3-0 libxkbcommon0 libgbm1 libasound2t64 || \
    apt-get install -y xvfb fonts-liberation libnss3 libatk-bridge2.0-0 libgtk-3-0 libxkbcommon0 libgbm1 libasound2
fi

if [[ ! -x "${VENV}/bin/python" ]]; then
  python3.12 -m venv "${VENV}"
fi

"${VENV}/bin/pip" install --upgrade pip
"${VENV}/bin/pip" install 'playwright==1.49.1'
"${VENV}/bin/python" -m playwright install chromium
install -d -m 0755 "${OPT_ROOT}/data/computer-shots"
log "локалният компютър е готов"

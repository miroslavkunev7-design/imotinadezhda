#!/usr/bin/env bash
# Local virtual computer for Ubuntu 24.04: Playwright, Chromium, Xvfb and the screenshot folder.
# Safe to run again: it installs only what is missing and ends with a real browser start.

set -euo pipefail

OPT_ROOT="${ONYX_ROOT:-/opt/onyx}"
VENV="${OPT_ROOT}/.venv"
ENV_FILE="${OPT_ROOT}/.env"
PLAYWRIGHT_VERSION="1.49.1"
PSUTIL_VERSION="6.1.1"

log() {
  printf '[onyx-computer] %s\n' "$*"
}

setting() {
  local value="${!1:-}"
  if [[ -z "${value}" && -r "${ENV_FILE}" ]]; then
    value="$(sed -n "s/^$1=//p" "${ENV_FILE}" | tail -n 1 | tr -d "\"'\r")"
  fi
  printf '%s' "${value:-$2}"
}

SHOTS_DIR="$(setting ONYX_COMPUTER_SHOTS_DIR "${OPT_ROOT}/data/computer-shots")"
CHROMIUM_PATH="$(setting ONYX_CHROMIUM_PATH "")"

if [[ "${EUID}" -eq 0 ]]; then
  missing=()
  for package in xvfb fonts-liberation fonts-dejavu-core; do
    dpkg -s "${package}" >/dev/null 2>&1 || missing+=("${package}")
  done
  if ((${#missing[@]})); then
    log "инсталирам ${missing[*]}"
    apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "${missing[@]}"
  fi
else
  log "без root права: пропускам системните пакети; Xvfb и библиотеките на Chromium трябва вече да са налични"
fi

if [[ ! -x "${VENV}/bin/python" ]]; then
  log "създавам ${VENV}"
  python3.12 -m venv "${VENV}"
fi

if ! "${VENV}/bin/python" - "${PLAYWRIGHT_VERSION}" "${PSUTIL_VERSION}" <<'PY'
import sys
from importlib.metadata import PackageNotFoundError, version

try:
    sys.exit(0 if [version("playwright"), version("psutil")] == sys.argv[1:] else 1)
except PackageNotFoundError:
    sys.exit(1)
PY
then
  log "инсталирам Playwright ${PLAYWRIGHT_VERSION}"
  "${VENV}/bin/python" -m pip install "playwright==${PLAYWRIGHT_VERSION}" "psutil==${PSUTIL_VERSION}"
fi

if [[ -n "${CHROMIUM_PATH}" ]]; then
  if [[ ! -x "${CHROMIUM_PATH}" ]]; then
    log "ONYX_CHROMIUM_PATH сочи към липсващ файл: ${CHROMIUM_PATH}" >&2
    exit 1
  fi
  log "използвам ${CHROMIUM_PATH}"
elif [[ "${EUID}" -eq 0 ]]; then
  "${VENV}/bin/python" -m playwright install --with-deps chromium
else
  "${VENV}/bin/python" -m playwright install chromium
fi

# Screenshots can show private pages, so only the service user may read them.
install -d -m 0700 "${SHOTS_DIR}"

log "пробвам дали браузърът тръгва"
"${VENV}/bin/python" - "${CHROMIUM_PATH}" <<'PY'
import sys

from playwright.sync_api import sync_playwright

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        executable_path=sys.argv[1] or None, args=["--no-sandbox", "--disable-dev-shm-usage"], timeout=60000
    )
    page = browser.new_page()
    page.set_content("<h1>Onyx</h1>")
    assert page.inner_text("h1") == "Onyx"
    browser.close()
PY

log "локалният компютър е готов"

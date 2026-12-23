#!/usr/bin/env bash
# Onyx 7.3 Stage 22, модул „Документи и файлове“: програмите за Word, Excel, PowerPoint, PDF и сканирани листове.
# Не пускай на живия сървър преди изричното одобрение на Миро. Може да се пуска повторно.
#
#   sudo bash scripts/stage22-docs.sh            инсталира липсващото и проверява
#   bash scripts/stage22-docs.sh --check         само проверява, нищо не променя

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OPT_ROOT="${ONYX_ROOT:-/opt/onyx}"
PYTHON="${ONYX_PYTHON:-${OPT_ROOT}/.venv/bin/python}"
PACKAGES=(libreoffice-writer libreoffice-calc libreoffice-impress poppler-utils tesseract-ocr tesseract-ocr-bul tesseract-ocr-eng
  fonts-dejavu-core fonts-liberation libpango-1.0-0 libpangocairo-1.0-0 libpangoft2-1.0-0)

log() {
  printf '[onyx-stage22-docs] %s\n' "$*"
}

if [[ "${1:-}" != "--check" ]]; then
  log "Инсталирам LibreOffice, четенето на сканирани листове и шрифтовете с български букви…"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install -y --no-install-recommends "${PACKAGES[@]}"
  log "Инсталирам библиотеките за документи…"
  "${PYTHON}" -m pip install -r "${SCRIPT_DIR}/../requirements.txt"
fi

missing=0
need() {
  if "${@:2}" >/dev/null 2>&1; then
    log "има: $1"
  else
    log "ЛИПСВА: $1"
    missing=1
  fi
}

need "LibreOffice (Word, Excel и PowerPoint към PDF)" bash -c 'command -v soffice || command -v libreoffice'
need "четене на български текст от скан" bash -c 'tesseract --list-langs 2>/dev/null | grep -qx bul'
need "библиотеките за документи" "${PYTHON}" -c 'import docx, openpyxl, pptx, pypdf, pdfplumber, pypdfium2, pillow_heif, weasyprint'

if ((missing)); then
  log "Не всичко е налице. Липсващото няма да работи и Onyx ще го казва."
  exit 1
fi
log "Готово. Таблицата за търсене във файловете се създава сама при следващото пускане на Onyx."

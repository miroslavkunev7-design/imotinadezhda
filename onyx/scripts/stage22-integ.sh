#!/usr/bin/env bash
# Onyx 7.3, Stage 22, Module 10: what the integrations need on the server. Safe to run twice.
set -euo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="${ONYX_ROOT:-/opt/onyx}"
KEY="${ONYX_CONNECTOR_KEY_FILE:-${ROOT}/ops/connector.key}"
IMAGE="${ONYX_SANDBOX_IMAGE:-onyx-sandbox:latest}"
PYTHON="${ONYX_PYTHON:-${ROOT}/.venv/bin/python}"
missing=0

say() { printf '%s\n' "$*"; }
lack() { printf 'ЛИПСВА: %s\n' "$*" >&2; missing=1; }

say "1. Библиотеки за календара и ключовете"
if [[ ! -x "${PYTHON}" ]]; then
  lack "средата на Python (${PYTHON}); първо пусни инсталацията на Onyx"
elif "${PYTHON}" -c 'import dateutil, cryptography' 2>/dev/null; then
  say "   Има ги."
else
  "${PYTHON}" -m pip install --quiet -r "${SRC}/requirements.txt"
  say "   Инсталирани са."
fi

say "2. Ключ, с който се заключват паролите за приложения"
if [[ -s "${KEY}" ]]; then
  say "   Вече има ключ. Не го сменям, иначе свързаните приложения ще искат нов вход."
elif [[ -n "${ONYX_CONNECTOR_KEY:-}" ]] || grep -qsE '^ONYX_CONNECTOR_KEY=.+' "${ROOT}/.env"; then
  say "   Ключът е в настройките на сървъра. Не правя втори."
else
  install -d -m 0700 "$(dirname "${KEY}")"
  (umask 077 && head -c 48 /dev/urandom | base64 | tr -d '\n' >"${KEY}")
  say "   Направих нов ключ. Приложение, свързано преди това, трябва да се свърже още веднъж."
fi
if [[ -s "${KEY}" ]]; then
  chmod 600 "${KEY}"
  say "   Пази копие от ${KEY} на друго място: архивът на Onyx нарочно не го съдържа."
fi

say "3. Готовите разширения"
if [[ "${SRC}" != "$(cd "${ROOT}" 2>/dev/null && pwd || true)" ]]; then
  install -d -m 0755 "${ROOT}/plugins"
  for old in echo-mcp echo-python; do rm -rf "${ROOT}/plugins/${old}"; done
  cp -R "${SRC}/plugins/." "${ROOT}/plugins/"
fi
chmod -R u=rwX,go=rX "${ROOT}/plugins"
say "   На място са."

say "4. Защитената среда, в която работят разширенията"
if ! command -v docker >/dev/null 2>&1; then
  lack "Docker; без него разширенията няма да се пускат"
elif docker image inspect "${IMAGE}" >/dev/null 2>&1; then
  say "   Има я."
elif [[ -d "${SRC}/sandbox" ]]; then
  docker build -t "${IMAGE}" "${SRC}/sandbox"
  say "   Построена е."
else
  lack "образът ${IMAGE}; пусни scripts/stage4-setup.sh"
fi

say "5. Връзка с пощенските сървъри"
for port in 993 465 587; do
  host=imap.gmail.com
  [[ "${port}" == 993 ]] || host=smtp.gmail.com
  if timeout 6 bash -c "exec 3<>/dev/tcp/${host}/${port}" 2>/dev/null; then
    say "   Порт ${port} е отворен."
  else
    say "   Порт ${port} е затворен оттук. Ако писмата не тръгват, поискай от доставчика на сървъра да го отвори."
  fi
done

if [[ "${missing}" == 1 ]]; then
  say "Не всичко е готово. Виж редовете „ЛИПСВА“ по-горе."
  exit 1
fi
say "Готово. Рестартирай Onyx: systemctl restart onyx-core"

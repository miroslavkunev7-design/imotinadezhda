#!/usr/bin/env bash
# Onyx 7.3 Stage 21 — plugins, native connectors, two-way sync. No n8n.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OPT_ROOT="${ONYX_ROOT:-/opt/onyx}"
python3 -m pip install -r "${ROOT}/requirements.txt"
mkdir -p "${OPT_ROOT}/ops" "${OPT_ROOT}/plugins"
if [[ ! -f "${OPT_ROOT}/ops/connector.key" ]]; then
  umask 077
  python3 - <<'PY' > "${OPT_ROOT}/ops/connector.key"
import secrets
print(secrets.token_urlsafe(48))
PY
  chmod 600 "${OPT_ROOT}/ops/connector.key"
fi
if [[ -d "${ROOT}/plugins" ]]; then
  cp -a "${ROOT}/plugins/." "${OPT_ROOT}/plugins/"
fi
echo "Stage 21 integrations ready. Restart onyx-core after pulling the branch."

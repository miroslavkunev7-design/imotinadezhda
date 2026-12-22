#!/usr/bin/env bash
# Decrypt and restore a local Onyx age archive. Requires explicit confirmation.

set -euo pipefail

ROOT="${ONYX_ROOT:-/opt/onyx}"
KEY="${ONYX_BACKUP_KEY:-${ROOT}/ops/backup.key}"
ARCHIVE="${1:-}"
CONFIRM="${ONYX_RESTORE_CONFIRM:-}"

die() {
  printf '[onyx-restore] ERROR: %s\n' "$*" >&2
  exit 1
}

[[ -n "${ARCHIVE}" ]] || die "употреба: restore.sh /opt/onyx/backups/onyx-daily-YYYYMMDD.tar.gz.age"
[[ -f "${ARCHIVE}" ]] || die "липсва архив ${ARCHIVE}"
[[ -f "${KEY}" ]] || die "липсва age ключ ${KEY}"
command -v age >/dev/null 2>&1 || die "липсва age"

if [[ "${CONFIRM}" != "yes" ]]; then
  printf 'Това ще презапише локалните Onyx данни от %s\n' "${ARCHIVE}"
  printf 'Напиши RESTORE за потвърждение: '
  read -r answer
  [[ "${answer}" == "RESTORE" ]] || die "restore е отказан"
fi

WORKDIR="$(mktemp -d /tmp/onyx-restore.XXXXXX)"
cleanup() {
  rm -rf "${WORKDIR}"
}
trap cleanup EXIT

age -d -i "${KEY}" -o "${WORKDIR}/onyx.tar.gz" "${ARCHIVE}"
tar -C "${WORKDIR}" -xzf "${WORKDIR}/onyx.tar.gz"

if [[ -d "${WORKDIR}/memory" ]]; then
  rm -rf "${ROOT}/memory"
  cp -a "${WORKDIR}/memory" "${ROOT}/memory"
fi
if [[ -d "${WORKDIR}/skills" ]]; then
  rm -rf "${ROOT}/skills"
  cp -a "${WORKDIR}/skills" "${ROOT}/skills"
fi
for folder in workspace-agents workspace/skills; do
  if [[ -d "${WORKDIR}/${folder}" ]]; then
    install -d "${ROOT}/${folder}"
    cp -a "${WORKDIR}/${folder}/." "${ROOT}/${folder}/"
  fi
done
[[ -f "${WORKDIR}/Caddyfile" ]] && cp -a "${WORKDIR}/Caddyfile" "${ROOT}/Caddyfile"
[[ -f "${WORKDIR}/livekit.yaml" ]] && cp -a "${WORKDIR}/livekit.yaml" "${ROOT}/livekit.yaml"
[[ -f "${WORKDIR}/docker-compose.yml" ]] && cp -a "${WORKDIR}/docker-compose.yml" "${ROOT}/docker-compose.yml"
if [[ -d "${WORKDIR}/models" ]]; then
  install -d "${ROOT}/models"
  cp -a "${WORKDIR}/models/." "${ROOT}/models/"
fi
if [[ -f "${WORKDIR}/onyx.sql" ]] && docker ps --format '{{.Names}}' | grep -qx onyx-postgres; then
  docker exec -i onyx-postgres psql -U onyx -d onyx <"${WORKDIR}/onyx.sql"
fi

printf '[onyx-restore] възстановяването завърши от %s\n' "${ARCHIVE}"

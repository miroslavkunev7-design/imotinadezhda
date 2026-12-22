#!/usr/bin/env bash
# Local encrypted Onyx backup. No cloud targets.

set -euo pipefail

ROOT="${ONYX_ROOT:-/opt/onyx}"
KEY="${ONYX_BACKUP_KEY:-${ROOT}/ops/backup.key}"
DEST="${ONYX_BACKUP_DIR:-${ROOT}/backups}"
STAMP="$(date +%Y%m%d-%H%M%S)"
DAY="$(date +%Y%m%d)"
WORKDIR="$(mktemp -d /tmp/onyx-backup.XXXXXX)"

cleanup() {
  rm -rf "${WORKDIR}"
}
trap cleanup EXIT

die() {
  printf '[onyx-backup] ERROR: %s\n' "$*" >&2
  exit 1
}

[[ -f "${KEY}" ]] || die "липсва age ключ ${KEY}"
command -v age >/dev/null 2>&1 || die "липсва age"
command -v age-keygen >/dev/null 2>&1 || die "липсва age-keygen"
install -d -m 0700 "${DEST}"

DUMP="${WORKDIR}/onyx.sql"
if command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}}' | grep -qx onyx-postgres; then
  docker exec onyx-postgres pg_dump -U onyx onyx >"${DUMP}"
elif command -v pg_dump >/dev/null 2>&1; then
  pg_dump -h 127.0.0.1 -U onyx onyx >"${DUMP}"
else
  die "няма pg_dump / onyx-postgres"
fi

ARCHIVE_DIR="${WORKDIR}/payload"
install -d "${ARCHIVE_DIR}"
cp -a "${DUMP}" "${ARCHIVE_DIR}/onyx.sql"
[[ -d "${ROOT}/memory" ]] && cp -a "${ROOT}/memory" "${ARCHIVE_DIR}/memory"
[[ -d "${ROOT}/skills" ]] && cp -a "${ROOT}/skills" "${ARCHIVE_DIR}/skills"
# Файловете на отделените агенти и инсталираните умения. Озвучените отговори се пропускат.
if [[ -d "${ROOT}/workspace-agents" ]]; then
  cp -a "${ROOT}/workspace-agents" "${ARCHIVE_DIR}/workspace-agents"
  find "${ARCHIVE_DIR}/workspace-agents" -mindepth 2 -maxdepth 2 -type d -name voice -exec rm -rf {} +
fi
if [[ -d "${ROOT}/workspace/skills" ]]; then
  install -d "${ARCHIVE_DIR}/workspace"
  cp -a "${ROOT}/workspace/skills" "${ARCHIVE_DIR}/workspace/skills"
fi
if [[ -d "${ROOT}/models" ]]; then
  install -d "${ARCHIVE_DIR}/models"
  find "${ROOT}/models" -maxdepth 1 -name 'Modelfile*' -exec cp -a {} "${ARCHIVE_DIR}/models/" \;
  [[ -f "${ROOT}/models/onyx-brain.txt" ]] && cp -a "${ROOT}/models/onyx-brain.txt" "${ARCHIVE_DIR}/models/onyx-brain.txt"
fi
[[ -f "${ROOT}/Caddyfile" ]] && cp -a "${ROOT}/Caddyfile" "${ARCHIVE_DIR}/Caddyfile"
[[ -f "${ROOT}/livekit.yaml" ]] && cp -a "${ROOT}/livekit.yaml" "${ARCHIVE_DIR}/livekit.yaml"
[[ -f "${ROOT}/docker-compose.yml" ]] && cp -a "${ROOT}/docker-compose.yml" "${ARCHIVE_DIR}/docker-compose.yml"

TAR="${WORKDIR}/onyx-${STAMP}.tar.gz"
tar -C "${ARCHIVE_DIR}" -czf "${TAR}" .
PUBKEY="$(age-keygen -y "${KEY}")"
OUT="${DEST}/onyx-daily-${DAY}.tar.gz.age"
age -r "${PUBKEY}" -o "${OUT}" "${TAR}"

if [[ "$(date +%u)" == "7" ]]; then
  cp -a "${OUT}" "${DEST}/onyx-weekly-${DAY}.tar.gz.age"
fi

mapfile -t DAILY < <(find "${DEST}" -maxdepth 1 -name 'onyx-daily-*.tar.gz.age' | sort)
if ((${#DAILY[@]} > 7)); then
  drop=$(( ${#DAILY[@]} - 7 ))
  for path in "${DAILY[@]:0:${drop}}"; do
    rm -f "${path}"
  done
fi
mapfile -t WEEKLY < <(find "${DEST}" -maxdepth 1 -name 'onyx-weekly-*.tar.gz.age' | sort)
if ((${#WEEKLY[@]} > 4)); then
  drop=$(( ${#WEEKLY[@]} - 4 ))
  for path in "${WEEKLY[@]:0:${drop}}"; do
    rm -f "${path}"
  done
fi

printf '[onyx-backup] записан %s\n' "${OUT}"

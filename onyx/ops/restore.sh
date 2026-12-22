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

psql_onyx() {
  if command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}}' | grep -qx onyx-postgres; then
    docker exec -i onyx-postgres psql -U onyx -d onyx "$@"
  else
    # -w: без парола спира веднага, вместо да чака някой да я напише.
    psql -w -h 127.0.0.1 -U onyx -d onyx "$@"
  fi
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
UNITS=()
HALFWAY=""
finish() {
  local code=$?
  rm -rf "${WORKDIR}"
  ((${#UNITS[@]} == 0)) || systemctl start "${UNITS[@]}" || code=1
  if ((code != 0)) && [[ -n "${HALFWAY}" ]]; then
    printf '[onyx-restore] ERROR: %s\n' "${HALFWAY}" >&2
  fi
  exit "${code}"
}
trap finish EXIT

age -d -i "${KEY}" -o "${WORKDIR}/onyx.tar.gz" "${ARCHIVE}"
tar -C "${WORKDIR}" -xzf "${WORKDIR}/onyx.tar.gz"
tail -n 20 "${WORKDIR}/onyx.sql" 2>/dev/null | grep 'database dump complete' >/dev/null ||
  die "базата в архива липсва или не е цяла, нищо не е сменено"
psql_onyx -qc 'SELECT 1' >/dev/null || die "базата не отговаря, нищо не е сменено"

# Докато данните се сменят, никой не бива да пише в тях. Наблюдението също спира, защото само вдига услугата.
for unit in onyx-watchdog.timer onyx-voice onyx-core; do
  if systemctl is-enabled --quiet "${unit}" 2>/dev/null; then
    UNITS+=("${unit}")
    systemctl stop "${unit}" || die "${unit} не спря, нищо не е сменено"
  fi
done

# Архивът е обикновен pg_dump и иска празна база. Всичко е в една транзакция: при грешка старите данни остават.
{
  printf '%s\n' \
    "SET lock_timeout = '60s';" \
    'SET client_min_messages = warning;' \
    'DROP SCHEMA public CASCADE;' \
    'CREATE SCHEMA public AUTHORIZATION pg_database_owner;' \
    'GRANT USAGE ON SCHEMA public TO PUBLIC;' \
    "COMMENT ON SCHEMA public IS 'standard public schema';"
  cat "${WORKDIR}/onyx.sql"
} | psql_onyx -q -v ON_ERROR_STOP=1 --single-transaction >/dev/null || die "базата не се възстанови, нищо не е сменено"

HALFWAY="базата е възстановена, но файловете не са докрай. Провери свободното място и пусни скрипта отново"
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
HALFWAY="данните са възстановени, но услугата не тръгна: journalctl -u onyx-core -n 80"

printf '[onyx-restore] възстановяването завърши от %s\n' "${ARCHIVE}"

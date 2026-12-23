#!/usr/bin/env bash
# Onyx 7.3 Stage 22 — качва готовите модули направо на живия сървър и подготвя връзката със сайта.
# Пуска се пак за всяка следваща версия: готовото се прескача. Домейнът и DNS не се пипат.
#
#   sudo bash scripts/stage22-live.sh            код, Studio, сертификат за IP адреса, модели, рисуване, среда за код
#   sudo bash scripts/stage22-live.sh --check    само проверява, нищо не променя
#   sudo bash scripts/stage22-live.sh --cert     само сертификатът и Caddy
#   sudo bash scripts/stage22-live.sh --rollback връща предишния код и предишния Caddyfile

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ONYX_SRC="$(cd "${SCRIPT_DIR}/.." && pwd)"
OPT_ROOT="${ONYX_ROOT:-/opt/onyx}"
ENV_FILE="${OPT_ROOT}/.env"
CADDYFILE="${OPT_ROOT}/Caddyfile"
CADDY="${ONYX_CADDY_CONTAINER:-onyx-caddy}"
CERTBOT="${OPT_ROOT}/certbot"
WEBROOT="${OPT_ROOT}/studio/dist"
ACME_ARGS=()
[[ -z "${ONYX_ACME_SERVER:-}" ]] || ACME_ARGS=(--server "${ONYX_ACME_SERVER}")
NOT_READY=()

log() { printf '[onyx-live] %s\n' "$*"; }
die() { printf '[onyx-live] ГРЕШКА: %s\n' "$*" >&2; exit 1; }

env_value() { sed -n "s/^$1=//p" "${ENV_FILE}" | tail -n 1; }

public_ip() {
  local ip
  ip="$(env_value ONYX_PUBLIC_IP)"
  [[ -n "${ip}" ]] || ip="$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')"
  [[ "${ip}" =~ ^[0-9]+(\.[0-9]+){3}$ && ! "${ip}" =~ ^(10|127|192\.168)\. ]] || die "не намирам публичния IP адрес. Сложи ONYX_PUBLIC_IP в ${ENV_FILE}"
  echo "${ip}"
}

# Файлът е закачен в контейнера по inode, затова се пише върху него, а не се заменя с нов.
use_caddyfile() {
  local fresh="$1"
  [[ -f "${CADDYFILE}.before-live" ]] || cp -a "${CADDYFILE}" "${CADDYFILE}.before-live"
  docker cp -q "${fresh}" "${CADDY}:/tmp/Caddyfile.new"
  docker exec "${CADDY}" caddy validate --config /tmp/Caddyfile.new --adapter caddyfile >/dev/null 2>"${fresh}.log" ||
    { tail -n 3 "${fresh}.log" >&2; die "новият Caddyfile не е верен, старият работи"; }
  cat "${fresh}" >"${CADDYFILE}"
  if docker exec "${CADDY}" cat /etc/caddy/Caddyfile | cmp -s - "${CADDYFILE}"; then
    docker exec "${CADDY}" caddy reload --force --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || die "Caddy не прие новите настройки"
  else
    docker restart "${CADDY}" >/dev/null
  fi
  rm -f "${fresh}" "${fresh}.log"
}

# $1: IP адресът, $2: internal или сертификатът от Let's Encrypt
caddyfile() {
  python3 - "${ONYX_SRC}/Caddyfile" "$1" "$2" <<'PY'
import sys
text, ip, kind = open(sys.argv[1], encoding="utf-8").read(), sys.argv[2], sys.argv[3]
def swap(old, new):
    global text
    if text.count(old) != 1:
        sys.exit(f"Caddyfile е различен от очакваното: {old!r}")
    text = text.replace(old, new)
# Пренасочването на порт 80 го прави самият файл; вграденото би прихванало и проверката от Let's Encrypt.
swap("\temail {$ONYX_ACME_EMAIL:onyx@localhost}\n", f"\temail {{$ONYX_ACME_EMAIL:onyx@localhost}}\n\tdefault_sni {ip}\n\tauto_https disable_redirects\n")
swap("\tredir https://{host}{uri} permanent\n",
     "\thandle /.well-known/acme-challenge/* {\n\t\troot * /opt/onyx/studio/dist\n\t\tfile_server\n\t}\n"
     "\thandle {\n\t\tredir https://{host}{uri} permanent\n\t}\n")
tls = "tls internal" if kind == "internal" else "tls /data/onyx-ip/fullchain.pem /data/onyx-ip/privkey.pem"
swap("https://{$ONYX_PUBLIC_IP:onyx.localhost} {\n\ttls internal\n", f"https://{ip} {{\n\t{tls}\n")
sys.stdout.write(text)
PY
}

certificate() {
  local ip fresh live="/etc/letsencrypt/live/onyx-ip"
  ip="$(public_ip)"
  docker ps --format '{{.Names}}' | grep -qx "${CADDY}" || die "контейнерът ${CADDY} не работи"
  if [[ ! -x "${CERTBOT}/bin/certbot" ]]; then
    log "слагам програмата за сертификати"
    python3 -m venv "${CERTBOT}"
    "${CERTBOT}/bin/pip" install -q 'certbot>=5.4'
  fi
  if [[ ! -d "${live}" ]]; then
    # Докато няма сертификат, старият остава и само се отваря пътят за проверката от Let's Encrypt.
    fresh="$(mktemp)"
    caddyfile "${ip}" internal >"${fresh}"
    use_caddyfile "${fresh}"
  fi
  install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
  cat >/etc/letsencrypt/renewal-hooks/deploy/onyx-ip.sh <<HOOK
#!/usr/bin/env bash
# Управлява се от onyx/scripts/stage22-live.sh: дава новия сертификат на Caddy.
set -euo pipefail
docker exec ${CADDY} mkdir -p /data/onyx-ip
docker cp -qL ${live}/fullchain.pem ${CADDY}:/data/onyx-ip/fullchain.pem
docker cp -qL ${live}/privkey.pem ${CADDY}:/data/onyx-ip/privkey.pem
docker exec ${CADDY} caddy reload --force --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1
HOOK
  chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/onyx-ip.sh
  log "искам сертификат за ${ip}"
  "${CERTBOT}/bin/certbot" certonly --webroot -w "${WEBROOT}" --ip-address "${ip}" --cert-name onyx-ip \
    --required-profile shortlived --keep-until-expiring --agree-tos --register-unsafely-without-email -n "${ACME_ARGS[@]}" ||
    die "Let's Encrypt не издаде сертификат. Порт 80 трябва да е отворен отвън"
  bash /etc/letsencrypt/renewal-hooks/deploy/onyx-ip.sh || true
  fresh="$(mktemp)"
  caddyfile "${ip}" public >"${fresh}"
  use_caddyfile "${fresh}"
  # Сертификатът е за шест дни и половина, затова се проверява два пъти на ден.
  cat >/etc/systemd/system/onyx-cert.service <<UNIT
[Unit]
Description=Onyx: renew the certificate of the IP address

[Service]
Type=oneshot
ExecStart=${CERTBOT}/bin/certbot renew -q --cert-name onyx-ip
UNIT
  cat >/etc/systemd/system/onyx-cert.timer <<UNIT
[Unit]
Description=Onyx: renew the certificate of the IP address twice a day

[Timer]
OnCalendar=*-*-* 04,16:20:00
RandomizedDelaySec=1800
Persistent=true

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable --now onyx-cert.timer >/dev/null 2>&1
  sleep 2
  curl -fsS --max-time 15 "https://${ip}/api/health" >/dev/null || die "https://${ip} още не отговаря с истински сертификат"
  log "https://${ip} работи с истински сертификат"
}

# Едно непълно допълнение не спира останалите: Onyx работи и казва честно какво още липсва.
part() {
  local name="$1"
  shift
  log "=== ${name}"
  if "$@"; then log "${name}: готово"; else NOT_READY+=("${name}"); log "${name}: НЕ е готово"; fi
}

vision_model() {
  # Моделът на Pro вижда и снимки, така в паметта стои един модел вместо два.
  ollama show onyx:pro >/dev/null 2>&1 || return 0
  if grep -q '^ONYX_VISION_MODEL=' "${ENV_FILE}"; then
    sed -i 's/^ONYX_VISION_MODEL=.*/ONYX_VISION_MODEL=onyx:pro/' "${ENV_FILE}"
  else
    printf '\nONYX_VISION_MODEL=onyx:pro\n' >>"${ENV_FILE}"
  fi
}

check() {
  bash "${SCRIPT_DIR}/stage15-setup.sh" --check
  log "публичен адрес: $(public_ip)"
  log "памет: $(free -g | awk '/^Mem:/{print $2}') GB, свободно място: $(df --output=avail -BG "${OPT_ROOT}" | tail -n 1 | tr -dc '0-9') GB, ядра: $(nproc)"
  bash "${SCRIPT_DIR}/stage22-effort.sh" --check || true
}

deploy() {
  check
  log "=== код и Studio (с архив на базата и връщане при грешка)"
  bash "${SCRIPT_DIR}/stage16-setup.sh"
  local folder
  for folder in modelfiles sandbox plugins; do
    [[ ! -d "${ONYX_SRC}/${folder}" ]] || rsync -a "${ONYX_SRC}/${folder}/" "${OPT_ROOT}/${folder}/"
  done
  part "сертификат и връзка за сайта" bash "${BASH_SOURCE[0]}" --cert
  part "модели за Basic, Pro, Ultra и UltraCode" bash "${SCRIPT_DIR}/stage22-effort.sh"
  vision_model
  part "среда за код" bash "${SCRIPT_DIR}/stage22-code.sh"
  part "рисуване, снимки и видео" bash "${SCRIPT_DIR}/stage22-media.sh"
  part "търсене и браузър" bash "${SCRIPT_DIR}/stage22-research.sh"
  part "документи и файлове" bash "${SCRIPT_DIR}/stage22-docs.sh"
  part "карта и приложения на екрана" bash "${SCRIPT_DIR}/stage22-ui.sh"
  part "разширения и свързани приложения" bash "${SCRIPT_DIR}/stage22-integ.sh"
  part "глас и разговори" bash "${SCRIPT_DIR}/stage22-voice.sh"
  systemctl restart onyx-core
  log "версия: $(git -C "${ONYX_SRC}" rev-parse --short HEAD 2>/dev/null || echo ?)"
  if ((${#NOT_READY[@]})); then
    printf '[onyx-live] остават: %s\n' "${NOT_READY[@]}"
    exit 1
  fi
  log "всичко е качено. За сайта във Vercel: ONYX_API_URL=https://$(public_ip), ONYX_API_TOKEN е стойността на ONYX_SITE_TOKEN от ${ENV_FILE}"
}

rollback() {
  bash "${SCRIPT_DIR}/stage15-setup.sh" --rollback
  if [[ -f "${CADDYFILE}.before-live" ]]; then
    cat "${CADDYFILE}.before-live" >"${CADDYFILE}"
    docker restart "${CADDY}" >/dev/null
  fi
  log "върнах предишния код и предишния Caddyfile"
}

[[ "${EUID}" -eq 0 ]] || die "пусни като root: sudo bash scripts/stage22-live.sh"
[[ -f "${ENV_FILE}" ]] || die "липсва ${ENV_FILE}"
case "${1:-}" in
  --check) check ;;
  --cert) certificate ;;
  --rollback) rollback ;;
  "") deploy ;;
  *) die "непозната опция $1" ;;
esac

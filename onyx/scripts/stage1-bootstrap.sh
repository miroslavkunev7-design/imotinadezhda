#!/usr/bin/env bash
# Onyx Stage 1 bootstrap — idempotent Ubuntu 24.04 setup for Contabo VPS.
# Installs base packages, UFW, fail2ban, Docker Engine + Compose plugin, and local Ollama.
# Pulls Gemma 4 and bge-m3, then builds onyx:core from the repo Modelfile.
# Does not touch the live imotinadezhda site, CRM, or production workflows.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ONYX_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
MODELFILE="${ONYX_ROOT}/modelfiles/onyx-core.Modelfile"

OLLAMA_HOST_BIND="127.0.0.1:11434"
OLLAMA_OVERRIDE_DIR="/etc/systemd/system/ollama.service.d"
OLLAMA_OVERRIDE_FILE="${OLLAMA_OVERRIDE_DIR}/onyx-stage1.conf"
DOCKER_KEYRING="/etc/apt/keyrings/docker.asc"
DOCKER_LIST="/etc/apt/sources.list.d/docker.list"

log() {
  printf '[onyx-stage1] %s\n' "$*"
}

die() {
  printf '[onyx-stage1] ERROR: %s\n' "$*" >&2
  exit 1
}

need_root() {
  if [[ "${EUID}" -ne 0 ]]; then
    die "пусни скрипта като root: sudo bash ${SCRIPT_DIR}/stage1-bootstrap.sh"
  fi
}

require_ubuntu_2404() {
  if [[ ! -r /etc/os-release ]]; then
    die "липсва /etc/os-release — скриптът е за Ubuntu 24.04"
  fi
  # shellcheck disable=SC1091
  . /etc/os-release
  if [[ "${ID:-}" != "ubuntu" || "${VERSION_ID:-}" != "24.04" ]]; then
    die "очакван Ubuntu 24.04, намерен ${PRETTY_NAME:-unknown}"
  fi
}

require_modelfile() {
  if [[ ! -f "${MODELFILE}" ]]; then
    die "Modelfile не е намерен: ${MODELFILE}"
  fi
}

apt_install() {
  export DEBIAN_FRONTEND=noninteractive
  export NEEDRESTART_MODE=a
  apt-get update
  apt-get -y -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold" upgrade
  apt-get install -y \
    curl \
    git \
    ufw \
    fail2ban \
    htop \
    ca-certificates \
    gnupg \
    jq \
    iproute2
}

configure_ufw() {
  log "конфигурирам UFW: 22/tcp, 80/tcp, 443/tcp"

  # Allow SSH before enabling the firewall so an active session is not dropped.
  ufw allow 22/tcp
  ufw allow 80/tcp
  ufw allow 443/tcp
  ufw default deny incoming
  ufw default allow outgoing

  if ufw status | grep -qi 'Status: active'; then
    log "UFW вече е активен"
  else
    ufw --force enable
  fi

  ufw status verbose
}

configure_fail2ban() {
  log "конфигурирам fail2ban за SSH"

  install -d -m 0755 /etc/fail2ban/jail.d
  cat >/etc/fail2ban/jail.d/onyx-sshd.local <<'EOF'
# Managed by onyx/scripts/stage1-bootstrap.sh
[DEFAULT]
bantime = 1h
findtime = 10m
maxretry = 5
backend = systemd

[sshd]
enabled = true
port = ssh
filter = sshd
maxretry = 5
EOF

  systemctl enable fail2ban
  systemctl restart fail2ban
  systemctl --no-pager --full status fail2ban || true
}

install_docker() {
  log "инсталирам Docker Engine и Compose plugin"

  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    log "Docker и Docker Compose вече са налични"
    systemctl enable --now docker
    return
  fi

  install -d -m 0755 /etc/apt/keyrings
  if [[ ! -f "${DOCKER_KEYRING}" ]]; then
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o "${DOCKER_KEYRING}"
    chmod a+r "${DOCKER_KEYRING}"
  fi

  local arch codename
  arch="$(dpkg --print-architecture)"
  # shellcheck disable=SC1091
  . /etc/os-release
  codename="${UBUNTU_CODENAME:-${VERSION_CODENAME}}"

  cat >"${DOCKER_LIST}" <<EOF
deb [arch=${arch} signed-by=${DOCKER_KEYRING}] https://download.docker.com/linux/ubuntu ${codename} stable
EOF

  apt-get update
  apt-get install -y \
    docker-ce \
    docker-ce-cli \
    containerd.io \
    docker-buildx-plugin \
    docker-compose-plugin \
    iproute2

  systemctl enable --now docker
  docker --version
  docker compose version
}

install_ollama() {
  log "инсталирам Ollama локално"

  if command -v ollama >/dev/null 2>&1; then
    log "Ollama вече е инсталирана"
  else
    curl -fsSL https://ollama.com/install.sh | sh
  fi

  command -v ollama >/dev/null 2>&1 || die "Ollama не се инсталира успешно"
}

configure_ollama_bind() {
  log "ограничавам Ollama само до ${OLLAMA_HOST_BIND}"

  install -d -m 0755 "${OLLAMA_OVERRIDE_DIR}"
  cat >"${OLLAMA_OVERRIDE_FILE}" <<EOF
# Managed by onyx/scripts/stage1-bootstrap.sh
# Keep the model API off the public network. Two loaded models fit the 48 GB RAM budget.
[Service]
Environment="OLLAMA_HOST=${OLLAMA_HOST_BIND}"
Environment="OLLAMA_NUM_PARALLEL=2"
Environment="OLLAMA_MAX_LOADED_MODELS=2"
EOF

  systemctl daemon-reload
  systemctl enable ollama
  systemctl restart ollama
}

wait_for_ollama() {
  local attempt
  for attempt in $(seq 1 60); do
    if curl -fsS "http://${OLLAMA_HOST_BIND}/api/tags" >/dev/null 2>&1; then
      log "Ollama отговаря на http://${OLLAMA_HOST_BIND} (опит ${attempt})"
      return 0
    fi
    sleep 1
  done
  die "Ollama не стартира на ${OLLAMA_HOST_BIND} в рамките на 60 секунди"
}

assert_ollama_localhost_only() {
  local listeners
  listeners="$(ss -lntH | awk '$4 ~ /:11434$/ { print $4 }')"
  if [[ -z "${listeners}" ]]; then
    die "нищо не слуша на порт 11434"
  fi
  if printf '%s\n' "${listeners}" | grep -Ev '^(127\.0\.0\.1:11434|\[::1\]:11434)$' >/dev/null; then
    die "Ollama слуша извън localhost: ${listeners}"
  fi
  log "Ollama слуша само локално: ${listeners}"
}

pull_and_create_models() {
  local base
  base="$(awk '$1 == "FROM" { print $2; exit }' "${MODELFILE}")"
  log "изтеглям ${base} и bge-m3"
  ollama pull "${base}"
  ollama pull bge-m3

  log "създавам локалния модел onyx:core от ${MODELFILE}"
  ollama create onyx:core -f "${MODELFILE}"
  ollama list
}

main() {
  need_root
  require_ubuntu_2404
  require_modelfile

  log "старт на Stage 1 bootstrap"
  log "Modelfile: ${MODELFILE}"

  apt_install
  configure_ufw
  configure_fail2ban
  install_docker
  install_ollama
  configure_ollama_bind
  wait_for_ollama
  assert_ollama_localhost_only
  pull_and_create_models

  log "Stage 1 bootstrap завърши. Следва: sudo bash ${SCRIPT_DIR}/stage1-verify.sh"
}

main "$@"

#!/usr/bin/env bash
# Onyx Stage 22, Module 6: drawing, photo editing, vision, text from scans, video and screens. All on this server.
# Safe to run twice: what is already in place is checked and left alone.
#   sudo bash onyx/scripts/stage22-media.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ONYX_SRC="$(cd "${SCRIPT_DIR}/.." && pwd)"
OPT_ROOT="${ONYX_ROOT:-/opt/onyx}"
ENV_FILE="${OPT_ROOT}/.env"
WORK="${OPT_ROOT}/build/media"

# Everything from outside is pinned: the program by commit, the files by revision and by sha256.
SD_REPO="https://github.com/leejet/stable-diffusion.cpp.git"
SD_COMMIT="addada676a2a1f23b49c69ad416185b72b74084d"
SD_MODEL_URL="https://huggingface.co/Green-Sky/SD-Turbo-GGUF/resolve/19a31586d02d64a73b4419bc193b3ecfaf38e1f0/sd_turbo-f16-q8_0.gguf"
SD_MODEL_SHA="d50be7655f0a554cf8041c145d88b210bd5f3c545423119dee62ae08cae51580"
TAESD_URL="https://huggingface.co/madebyollin/taesd/resolve/614f76814bbe30edbe2e627ace1c2234c81a2c0e/diffusion_pytorch_model.safetensors"
TAESD_SHA="db169d69145ec4ff064e49d99c95fa05d3eb04ee453de35824a6d0f325513549"
CUTOUT_URL="https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx"
CUTOUT_SHA="309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8"
VISION_BASE="${ONYX_VISION_BASE:-qwen2.5vl:7b}"

log() { printf '[onyx-media] %s\n' "$*"; }
die() { printf '[onyx-media] ГРЕШКА: %s\n' "$*" >&2; exit 1; }

env_value() {
  sed -n "s/^$1=//p" "${ENV_FILE}" | tail -n 1
}

# Replaces the line when it is there and adds it when it is not. Nothing else in the file changes.
set_env() {
  local key="$1" value="$2"
  if grep -q "^${key}=" "${ENV_FILE}"; then
    [[ "$(env_value "${key}")" == "${value}" ]] && return 0
    sed -i "s|^${key}=.*|${key}=${value}|" "${ENV_FILE}"
    log "смених ${key} на ${value}"
  else
    # A file without a last new line would glue the two settings together.
    [[ -s "${ENV_FILE}" && -n "$(tail -c 1 "${ENV_FILE}")" ]] && printf '\n' >>"${ENV_FILE}"
    printf '%s=%s\n' "${key}" "${value}" >>"${ENV_FILE}"
    log "добавих ${key}=${value}"
  fi
}

set_env_if_missing() {
  grep -q "^$1=." "${ENV_FILE}" || set_env "$1" "$2"
}

# The old limits were set for a much slower model or would cut a long answer in the middle.
raise_env() {
  local now
  now="$(env_value "$1")"
  if [[ ! "${now}" =~ ^[0-9]+$ || "${now}" -lt "$2" ]]; then set_env "$1" "$2"; fi
}

need_space() {
  local free
  free="$(df --output=avail -BG "${OPT_ROOT}" | tail -n 1 | tr -dc '0-9')"
  [[ "${free}" -ge "$1" ]] || die "свободни са само ${free} GB, а $2 иска поне $1 GB"
}

checksum_ok() {
  [[ -f "$1" ]] && printf '%s  %s\n' "$2" "$1" | sha256sum --check --status
}

fetch() {
  local url="$1" target="$2" sum="$3" name="$4"
  if checksum_ok "${target}" "${sum}"; then
    log "${name}: вече е на място"
    return 0
  fi
  log "${name}: свалям"
  curl -fL --retry 3 --connect-timeout 20 --no-progress-meter -o "${target}.part" "${url}"
  if ! checksum_ok "${target}.part" "${sum}"; then
    rm -f "${target}.part"
    die "${name}: сваленият файл не е очакваният и е изтрит"
  fi
  mv -f "${target}.part" "${target}"
  chmod 0644 "${target}"
}

install_programs() {
  log "инсталирам програмите за видео, четене на текст, PDF, шрифтове и компилиране"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq --no-install-recommends \
    ffmpeg poppler-utils tesseract-ocr tesseract-ocr-bul tesseract-ocr-eng tesseract-ocr-osd fonts-dejavu-core \
    git ca-certificates curl cmake ninja-build g++
  local language found
  found="$(tesseract --list-langs 2>&1)"
  for language in bul eng osd; do
    grep -qx "${language}" <<<"${found}" || die "езикът ${language} за четене на текст не се инсталира"
  done
}

install_drawing() {
  local bin="${OPT_ROOT}/bin/sd" stamp="${OPT_ROOT}/bin/sd.commit" source="${WORK}/stable-diffusion.cpp"
  if [[ -x "${bin}" && -f "${stamp}" && "$(<"${stamp}")" == "${SD_COMMIT}" ]]; then
    log "програмата за рисуване вече е на място"
    return 0
  fi
  need_space 6 "компилирането на програмата за рисуване"
  log "компилирам програмата за рисуване, отнема от 5 до 20 минути"
  if [[ ! -d "${source}/.git" ]]; then
    rm -rf "${source}"
    git init -q "${source}"
    git -C "${source}" remote add origin "${SD_REPO}"
  fi
  git -C "${source}" fetch -q --depth 1 origin "${SD_COMMIT}"
  git -C "${source}" checkout -q --force FETCH_HEAD
  git -C "${source}" submodule update -q --init --recursive --depth 1 ggml
  nice -n 15 cmake -S "${source}" -B "${source}/build" -G Ninja -DCMAKE_BUILD_TYPE=Release \
    -DSD_BUILD_EXAMPLES=ON -DSD_WEBP=OFF -DSD_WEBM=OFF -DSD_OPENSSL=OFF >/dev/null
  nice -n 15 cmake --build "${source}/build" --target sd-cli
  install -m 0755 "${source}/build/bin/sd-cli" "${bin}"
  printf '%s\n' "${SD_COMMIT}" >"${stamp}"
  rm -rf "${WORK}"
}

install_models() {
  checksum_ok "${OPT_ROOT}/models/sd_turbo-f16-q8_0.gguf" "${SD_MODEL_SHA}" || need_space 4 "моделът за рисуване"
  fetch "${SD_MODEL_URL}" "${OPT_ROOT}/models/sd_turbo-f16-q8_0.gguf" "${SD_MODEL_SHA}" "модел за рисуване (2 GB)"
  fetch "${TAESD_URL}" "${OPT_ROOT}/models/taesd.safetensors" "${TAESD_SHA}" "бърз декодер за картинките"
  fetch "${CUTOUT_URL}" "${OPT_ROOT}/models/u2netp.onnx" "${CUTOUT_SHA}" "модел за махане на фона"
}

write_settings() {
  set_env ONYX_IMAGE_BACKEND sdcpp
  set_env ONYX_SD_BIN "${OPT_ROOT}/bin/sd"
  set_env ONYX_SD_MODEL "${OPT_ROOT}/models/sd_turbo-f16-q8_0.gguf"
  set_env ONYX_SD_TAESD "${OPT_ROOT}/models/taesd.safetensors"
  set_env ONYX_CUTOUT_MODEL "${OPT_ROOT}/models/u2netp.onnx"
  # 0 lets the program take every real core. The language model waits while a picture is drawn.
  set_env_if_missing ONYX_IMAGE_THREADS 0
  raise_env ONYX_IMAGE_TIMEOUT 420
  raise_env ONYX_VISION_TIMEOUT 300
}

# The capability stands alone on its line. The word also appears in the instructions of a model, which proves nothing.
sees() {
  local shown
  shown="$(ollama show "$1" 2>/dev/null)" || return 1
  grep -Eq '^[[:space:]]+vision[[:space:]]*$' <<<"${shown}"
}

install_vision() {
  command -v ollama >/dev/null 2>&1 || die "липсва Ollama, първо пусни stage2-setup.sh"
  local wanted core
  wanted="$(env_value ONYX_VISION_MODEL)"
  wanted="${wanted:-onyx:vision}"
  core="$(env_value ONYX_CORE_MODEL)"
  core="${core:-onyx:core}"
  if sees "${wanted}"; then
    log "моделът за снимки ${wanted} вече е готов"
  elif sees "${core}"; then
    # One model for words and pictures stays loaded once, so nothing is swapped in the memory.
    set_env ONYX_VISION_MODEL "${core}"
    log "основният модел ${core} вижда и снимки, друг не е нужен"
  else
    need_space 10 "моделът за снимки"
    log "свалям модела за снимки ${VISION_BASE} (около 6 GB)"
    ollama pull "${VISION_BASE}"
    sed "s|^FROM .*|FROM ${VISION_BASE}|" "${ONYX_SRC}/modelfiles/onyx-vision.Modelfile" >"${OPT_ROOT}/modelfiles/onyx-vision.Modelfile"
    ollama create onyx:vision -f "${OPT_ROOT}/modelfiles/onyx-vision.Modelfile"
    set_env ONYX_VISION_MODEL onyx:vision
    sees onyx:vision || die "моделът за снимки е свален, но не приема снимки"
  fi
}

# One real picture: only this shows that the program, the model and the decoder fit together on this processor.
draw_once() {
  local picture started threads
  picture="$(mktemp --suffix=.png)"
  threads="$(env_value ONYX_IMAGE_THREADS)"
  local -a extra=()
  [[ "${threads:-0}" -gt 0 ]] && extra=(-t "${threads}")
  log "рисувам една пробна картинка 512 на 512"
  started="${SECONDS}"
  if ! timeout 780 "${OPT_ROOT}/bin/sd" -m "${OPT_ROOT}/models/sd_turbo-f16-q8_0.gguf" --taesd "${OPT_ROOT}/models/taesd.safetensors" \
    -p "a small white house with a red roof, garden, sunny day, photo" -o "${picture}" -W 512 -H 512 \
    --steps 1 --cfg-scale 1 --seed 7 "${extra[@]}" >"${picture}.log" 2>&1 || [[ ! -s "${picture}" ]]; then
    tail -n 15 "${picture}.log" >&2
    rm -f "${picture}" "${picture}.log"
    die "пробната картинка не се получи"
  fi
  log "пробната картинка стана за $((SECONDS - started)) сек."
  rm -f "${picture}" "${picture}.log"
}

restart_core() {
  if ! systemctl cat onyx-core.service >/dev/null 2>&1; then
    log "услугата onyx-core още не е инсталирана, пропускам рестарта"
    return 0
  fi
  log "рестартирам onyx-core"
  systemctl restart onyx-core
  for _ in $(seq 1 60); do
    curl -fsS http://127.0.0.1:8000/api/health >/dev/null 2>&1 && { log "Onyx отговаря"; return 0; }
    sleep 1
  done
  die "onyx-core не отговори след рестарта, виж: journalctl -u onyx-core -n 50"
}

main() {
  [[ "${EUID}" -eq 0 ]] || die "пусни го като root: sudo bash ${SCRIPT_DIR}/stage22-media.sh"
  [[ -f "${ENV_FILE}" ]] || die "липсва ${ENV_FILE}, първо пусни предишните етапи"
  install -d -m 0755 "${OPT_ROOT}/bin" "${OPT_ROOT}/models" "${OPT_ROOT}/modelfiles" "${WORK}"
  install_programs
  install_drawing
  install_models
  install_vision
  write_settings
  draw_once
  restart_core
  log "готово: рисуване, обработка на снимки, разглеждане, текст от снимки, видео и екран"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi

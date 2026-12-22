#!/usr/bin/env bash
# Module 4: the locked container for code and tests, the packages for tables and the model that writes code.
# Safe to run again: what is already in place is left alone. --without-model skips the 5 GB download.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OPT_ROOT="${ONYX_ROOT:-/opt/onyx}"
IMAGE="${ONYX_SANDBOX_IMAGE:-onyx-sandbox:latest}"
WITH_MODEL=1
[[ "${1:-}" == "--without-model" ]] && WITH_MODEL=0

say() { echo "[код] $*"; }
fail() { echo "[код] $*" >&2; exit 1; }

say "Слагам пакетите за таблици (и за стария формат на Excel)."
PYTHON="$OPT_ROOT/.venv/bin/python"
[[ -x "$PYTHON" ]] || PYTHON="$(command -v python3)" || fail "Няма Python на този сървър."
if "$PYTHON" -c "import openpyxl, xlrd" 2>/dev/null; then
  say "Пакетите вече са сложени."
else
  "$PYTHON" -m pip install -r "$ROOT/requirements.txt"
fi

command -v docker >/dev/null 2>&1 || fail "Няма Docker. Без него код и тестове не се пускат, а Onyx казва това на човека."
docker info >/dev/null 2>&1 || fail "Docker не отговаря. Пусни го и повтори: sudo systemctl start docker"

# Етикетът пази от коя рецепта е сглобена средата, за да не се сглобява наново без причина.
RECIPE="$(sha256sum "$ROOT/sandbox/Dockerfile" | cut -c1-16)"
BUILT="$(docker image inspect --format '{{index .Config.Labels "onyx.recipe"}}' "$IMAGE" 2>/dev/null || true)"
if [[ "$BUILT" == "$RECIPE" ]]; then
  say "Изолираната среда е готова отпреди."
else
  say "Сглобявам изолираната среда. Отнема няколко минути."
  docker build --label "onyx.recipe=$RECIPE" -t "$IMAGE" "$ROOT/sandbox"
fi

say "Проверявам, че средата няма интернет и пълни права."
docker run --rm --pull never --network none --read-only --cap-drop ALL --security-opt no-new-privileges --user 10001:10001 \
  --memory 512m --pids-limit 64 --tmpfs /tmp "$IMAGE" python -c '
import os, socket, sys
if os.getuid() == 0:
    sys.exit("програмата върви с пълни права")
try:
    socket.create_connection(("1.1.1.1", 53), 3)
except OSError:
    pass
else:
    sys.exit("средата има интернет")
' || fail "Средата не е затворена, както трябва. Не я ползвай, докато това не се оправи."
say "Средата е затворена."

if [[ "$WITH_MODEL" == 0 ]]; then
  say "Моделът за код е пропуснат по твое желание. Кодът се пише с основния модел."
elif ! command -v ollama >/dev/null 2>&1; then
  say "Няма Ollama, затова моделът за код не е сложен. Кодът се пише с основния модел."
elif ollama list 2>/dev/null | grep -q '^onyx:coder'; then
  say "Моделът за код вече е сложен."
else
  say "Тегля модела за код (около 5 GB)."
  bash "$ROOT/scripts/stage18-coder-setup.sh"
fi

say "Готово. Рестартирай ядрото, за да влезе промяната: sudo systemctl restart onyx-core"

#!/usr/bin/env bash
# Local vision / video / screen stack for Onyx Module 6. No cloud APIs.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MODELFILE="$ROOT/modelfiles/onyx-vision.Modelfile"

if command -v apt-get >/dev/null 2>&1; then
  sudo apt-get install -y ffmpeg tesseract-ocr tesseract-ocr-bul tesseract-ocr-eng || true
fi

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "ffmpeg липсва — видео анализът ще ползва fallback само ако подадеш extractor" >&2
fi

if ! command -v ollama >/dev/null 2>&1; then
  echo "липсва ollama" >&2
  exit 1
fi

ollama pull qwen2.5vl:7b
ollama create onyx:vision -f "$MODELFILE"
echo "onyx:vision е готов. OCR ползва tesseract, ако е инсталиран, иначе vision модела."

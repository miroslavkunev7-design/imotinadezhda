#!/usr/bin/env bash
# Local coder model for Onyx Module 4. No cloud APIs.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MODELFILE="$ROOT/modelfiles/onyx-coder.Modelfile"

if ! command -v ollama >/dev/null 2>&1; then
  echo "липсва ollama" >&2
  exit 1
fi

ollama pull qwen2.5-coder:7b
ollama create onyx:coder -f "$MODELFILE"
echo "onyx:coder е готов. Ако pull не мине, Onyx ползва onyx:core."

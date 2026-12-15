#!/bin/bash
set -euo pipefail
# Use the OIDN runtime distributed with the bpy wheel. No external headers needed.
: "${TOUR_WORK:?Set TOUR_WORK to a writable Blender asset cache}"
cd "$(dirname "$0")"
python_bin="${PYTHON_BIN:-python}"
lib="$("$python_bin" -c 'from pathlib import Path; import importlib.util; print(Path(importlib.util.find_spec("bpy").origin).resolve().parent/"lib")')"
mkdir -p "$TOUR_WORK/web"
g++ -std=c++17 -O3 lightmap.cpp -L "$lib" -Wl,-rpath,"$lib" -l:libOpenImageDenoise.so.2 -l:libwebp.so.7 -o "$TOUR_WORK/web/lightmap"

#!/bin/bash
set -euo pipefail
# On Debian with libembree-dev the headers live under /usr/include/embree4.
: "${TOUR_WORK:?Set TOUR_WORK to a writable Blender asset cache}"
cd "$(dirname "$0")"
mkdir -p "$TOUR_WORK/web"
g++ -std=c++17 -O3 -fopenmp -I"${EMBREE_INCLUDE:-/usr/include}" contact.cpp \
    -l:libembree4.so.4 -l:libwebp.so.7 -o "$TOUR_WORK/web/contact"

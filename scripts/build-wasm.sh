#!/usr/bin/env bash
# Rebuilds src/engine/wasm from engine/retrores.c. Needs emcc on PATH (source emsdk_env.sh first).
set -euo pipefail
cd "$(dirname "$0")/.."
emcc engine/retrores.c -O3 -o src/engine/wasm/retrores.mjs \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=worker \
  -sINVOKE_RUN=0 -sEXPORTED_RUNTIME_METHODS=FS,callMain \
  -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=1048576 -sFORCE_FILESYSTEM=1

#!/usr/bin/env bash
# Compile the classical engine to WebAssembly for the website (docs/).
# Needs Emscripten: sudo apt install emscripten   (or the official emsdk)
set -e                                                     # stop at the first error
cd "$(dirname "$0")/.."                                    # run from the repository root
emcc -O3 -std=c++17 -DDEFAULT_HASH_MB=32 \
     week4_classical_engine/engine.cpp \
     -o docs/engine/engine.js \
     -sENVIRONMENT=worker -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=67108864 \
     -sEXPORTED_FUNCTIONS='["_uci_command","_main"]' -sEXPORTED_RUNTIME_METHODS='["ccall"]'
echo "Wrote docs/engine/engine.js and docs/engine/engine.wasm"

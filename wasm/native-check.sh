#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
tar xf wasm/webcli.tar.gz -C "$work" --strip-components=1
make -C "$work" pvac/build/libpvac.so lib/tweetnacl.o lib/randombytes.o
for name in native native-flow; do
 g++ -std=c++17 -O2 -I"$work" -I"$work/pvac" "wasm/$name.cpp" "$work/lib/"{tweetnacl,randombytes}.o -L"$work/pvac/build" -lpvac -lcrypto -Wl,-rpath,"$work/pvac/build" -o "$work/$name"
done
NATIVE="$work/fixture" node wasm/test.mjs
"$work/native" <"$work/fixture"
python3 wasm/native-flow.py "$work/native-flow"

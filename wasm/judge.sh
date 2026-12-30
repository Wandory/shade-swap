#!/usr/bin/env bash
# Judges proofs made by the browser engine with the Octra node's own code.
# PROOFS=/path/proofs.txt node tests/browser/real-proofs.mjs, then: judge.sh /path/proofs.txt /path/to/lite_node
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
bin=$(mktemp)
g++ -std=c++17 -O2 -march=native -w -I"$2/pvac/include" -I"$2/pvac_ffi" "$here/nodecheck.cpp" -o "$bin" -lpthread
"$bin" "$1"
rm "$bin"

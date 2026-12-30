#!/usr/bin/env bash
# parallel.* uses threads and works on several operations at once. kernel.* is
# for pages without shared memory and for the server.
set -euo pipefail
cd "$(dirname "$0")/.."
WORK="${VEIL_BUILD:-$PWD/.build}"
web="$WORK/webcli"
ssl="$WORK/openssl"
flags=(-O3 -msimd128 -fexceptions -Wno-deprecated-declarations -I"$web" -I"$web/pvac" -I"$web/pvac/include" -I"$ssl/include")
link=(-sMODULARIZE -sEXPORT_ES6 -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=4GB -sSTACK_SIZE=8388608 -sEXPORTED_FUNCTIONS=_execute,_start,_poll -sEXPORTED_RUNTIME_METHODS=ccall,HEAPU8 -sENVIRONMENT=worker,node)
compile() {
 out="$WORK/$1"; shift; mkdir -p "$out"
 emcc -O3 "$@" -c "$web/lib/tweetnacl.c" -o "$out/tweet.o"
 emcc -O3 "$@" -c "$web/lib/randombytes.c" -o "$out/random.o"
 em++ -std=c++17 "${flags[@]}" "$@" -c "$web/pvac/pvac_c_api.cpp" -o "$out/pvac.o"
 em++ -std=c++17 "${flags[@]}" "$@" -c wasm/worker.cpp -o "$out/worker.o"
}
compile threads -pthread
em++ "${flags[@]}" -pthread "$WORK/threads/"*.o "$ssl/libcrypto.a" "${link[@]}" -sDEFAULT_PTHREAD_STACK_SIZE=4194304 '-sPTHREAD_POOL_SIZE=(Module["lanes"]||4)+(Module["jobs"]||1)' -sPTHREAD_POOL_SIZE_STRICT=2 -o public/parallel.mjs
compile single
em++ "${flags[@]}" "$WORK/single/"*.o "$ssl/libcrypto.a" "${link[@]}" -o public/kernel.mjs

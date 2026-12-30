#!/usr/bin/env bash
# Requires the Emscripten 4.0.10 environment (emcc, em++, emar, emranlib).
set -euo pipefail
cd "$(dirname "$0")/.."
WORK="${VEIL_BUILD:-$PWD/.build}"
mkdir -p "$WORK"/{webcli,openssl}
printf '%s  %s\n' 71716c6b2add058162b05f9b96c3848438ea938108026f3ce32ac1708bbcad75 wasm/webcli.tar.gz | sha256sum -c -
tar xf wasm/webcli.tar.gz -C "$WORK/webcli" --strip-components=1
if [ ! -f "$WORK/openssl.tar.gz" ]; then
 curl -fLSs https://codeload.github.com/openssl/openssl/tar.gz/refs/tags/openssl-3.5.5 -o "$WORK/openssl.tar.gz"
fi
printf '%s  %s\n' 4ca7d770686ae621c88c78ee20a49c11aaa984c354ed038137ba87850e5386b8 "$WORK/openssl.tar.gz" | sha256sum -c -
tar xf "$WORK/openssl.tar.gz" -C "$WORK/openssl" --strip-components=1
(
 cd "$WORK/openssl"
 emconfigure ./Configure linux-generic32 no-asm no-shared no-threads no-tests no-ui-console no-dso no-engine no-module no-sock no-dgram no-stdio no-secure-memory no-async -O3 -pthread
 make -j4 CROSS_COMPILE='' CC='emcc -pthread' AR=emar RANLIB=emranlib build_generated
 make -j4 CROSS_COMPILE='' CC='emcc -pthread' AR=emar RANLIB=emranlib libcrypto.a
)
tools="$PWD/wasm"
# portable: AES without processor instructions. wide: 64-bit products without
# library calls. pool: random numbers in blocks, points shared with the checker.
(cd "$WORK/webcli" && python3 "$tools/portable.py" && python3 "$tools/wide.py" && python3 "$tools/pool.py")
bash wasm/build.sh

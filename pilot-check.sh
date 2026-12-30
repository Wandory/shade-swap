#!/bin/bash
set -eu
cd "$(dirname "$0")"
dir=$(mktemp -d "$PWD/.trial-XXXXXXXX")
ln -s "$PWD/dist" "$dir/dist"
(cd "$dir"; exec env VEIL_PRIVATE_PILOT=manual PORT=4192 node --use-env-proxy ../service.mjs) &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
sleep 1
node tests/browser/pilot-check.mjs
kill "$pid"
wait "$pid" || true
trap - EXIT
(cd "$dir"; VEIL_PRIVATE_PILOT=manual node --use-env-proxy ../preflight.mjs 0.002)

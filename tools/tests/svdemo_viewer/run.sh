#!/usr/bin/env bash
# Cross-check the browser .sbd parser against the C++ writer, and syntax-check
# the replay viewer scripts. No server, no Wine, no browser required.
set -euo pipefail
root="$(cd "$(dirname "$0")/../../.." && pwd)"
viewer="$root/public/replay"
tests="$root/tools/tests/svdemo_viewer"
out="${TMPDIR:-/tmp}/sofbuddy_replay_test"
mkdir -p "$out"

g++ -std=c++17 -Wall -Wextra \
    -I"$tests" \
    -o "$out/make_fixture" \
    "$tests/make_fixture.cpp"

"$out/make_fixture" "$out/fixture.sbd"

node --check "$viewer/svdemo.js"
node --check "$viewer/bsp.js"
node --check "$viewer/m32.js"
node --check "$viewer/pak.js"
node --check "$viewer/actors.js"
node --check "$viewer/bspgl.js"
node --check "$viewer/viewer.js"
node "$tests/parser.test.mjs" "$out/fixture.sbd"
node "$tests/bsp.test.mjs"
node "$tests/m32.test.mjs"
node "$tests/pak.test.mjs"
node "$tests/actors.test.mjs"

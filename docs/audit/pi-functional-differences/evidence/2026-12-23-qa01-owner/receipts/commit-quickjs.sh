#!/usr/bin/env bash
set -u
ulimit -c 0
node --version
sha256sum /usr/local/bin/node node_modules/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm
status=0
for sample in {1..32}; do
  if (( sample % 2 )); then order='node quickjs'; else order='quickjs node'; fi
  for arm in $order; do
    code=0
    timeout 15 node compare.cjs "$arm" || code=$?
    printf 'sample=%s arm=%s exit=%s\n' "$sample" "$arm" "$code"
    if (( code )); then status=1; fi
  done
done
grep . /sys/fs/cgroup/memory.events
exit "$status"

#!/usr/bin/env bash
# Disposable standalone control. Run once in a clean, offline test container.
set -eu
ulimit -c 0
cd "$(mktemp -d)"
printf 'const answer: number = 42; export default answer;\n' > value.ts
printf 'const { default: value } = await import("./value.ts"); if (value !== 42) throw Error("unexpected value"); console.log(value);\n' > main.mjs
node --version
uname -srmo
sha256sum "$(command -v node)" value.ts main.mjs
grep . /sys/fs/cgroup/memory.events
sample() {
  local name=$1 status=0
  node main.mjs >"$name.out" 2>"$name.err" || status=$?
  printf '%s exit=%d bytes=%s value=%s\n' "$name" "$status" "$(wc -c <"$name.out")" "$(head -c 40 "$name.out")" >"$name.log"
  head -c 2000 "$name.err" >>"$name.log"
}
for i in {001..128}; do sample "serial-$i"; done
for i in {01..16}; do
  for j in {1..8}; do sample "batch-$i-$j" & done
  wait
done
for f in serial-*.log batch-*.log; do head -c 2200 "$f"; done
grep . /sys/fs/cgroup/memory.events
sha256sum "$(command -v node)" value.ts main.mjs
[[ $(grep -hl '^.* exit=0 bytes=3 value=42$' *.log | wc -l) = 256 ]]

#!/usr/bin/env bash
set -eu
out=$1; base=$2; candidate=$3
mkdir -p "$out"
for revision in "$base" "$candidate"; do
  set +e
  docker run --rm --network none --init "ai-harness:v013-$revision" bash -c 'set -euo pipefail; cd /app/packages/web/dist; find . -type f -print0 | sort -z | xargs -0 sha256sum' \
    > "$out/$revision-web-assets.txt" 2> "$out/$revision-web-assets.log"
  status=$?
  set -e
  echo "$status" > "$out/$revision-web-assets.exit"
  test "$status" = 0
  test -s "$out/$revision-web-assets.txt"
done
set +e
cmp "$out/$base-web-assets.txt" "$out/$candidate-web-assets.txt" > "$out/web-comparison.log" 2>&1
status=$?
set -e
echo "$status" > "$out/web-comparison.exit"
test "$status" = 0
printf '%s\n' "$(wc -l < "$out/$candidate-web-assets.txt") matching emitted Web files (same paths and SHA-256)." >> "$out/web-comparison.log"

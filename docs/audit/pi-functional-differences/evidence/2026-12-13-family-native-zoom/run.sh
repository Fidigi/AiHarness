#!/usr/bin/env bash
set -euo pipefail
s=$(cd "$(dirname "$0")" && pwd)
mode=$1
n="aih-family-native-zoom-$mode"
docker create --name "$n" --network none --shm-size=1g ai-harness-at:v013-d72c3b0b
docker cp "$s/family-zoom.spec.ts" "$n":/app/tests/desktop-accessibility/family-zoom.spec.ts
docker cp "$s/at-playwright.config.ts" "$n":/app/tests/desktop-accessibility/playwright.config.ts
if ! docker start -a "$n" > "$s/$mode.log" 2>&1; then :; fi
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$mode.exit"
docker cp "$n":/tmp/desktop-accessibility "$s/$mode"

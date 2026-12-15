#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); mode=$1
n=aih-info-zoom-$mode
docker create --name "$n" --network none --shm-size=1g ai-harness-at:v013-a4736e53
docker cp "$s/toolbar-zoom.spec.ts" "$n":/app/tests/desktop-accessibility/toolbar-zoom.spec.ts
docker cp "$s/at-playwright.config.ts" "$n":/app/tests/desktop-accessibility/playwright.config.ts
docker start --attach "$n" > "$s/$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$mode.exit"
docker cp "$n":/tmp/desktop-accessibility "$s/$mode"

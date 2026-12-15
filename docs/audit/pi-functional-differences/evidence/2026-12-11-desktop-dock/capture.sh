#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd)
r=$1; n=aih-desktop-dock-display-$r
docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test -c e2e/desktop-composer-dock.config.ts --workers=1 --retries=0 --reporter=list
for f in "$s"/desktop-composer-dock.{config,spec}.ts; do docker cp "$f" "$n":/app/e2e/; done
docker start -a "$n" > "$s/$r-display.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-display.exit"
mkdir -p "$s/$r-display"
docker cp "$n":/app/test-results/. "$s/$r-display/"

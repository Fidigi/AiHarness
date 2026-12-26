#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=${2:-hints}
n=aih-close-hint-$r-$mode
docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test e2e/accessibility.spec.ts -c e2e/icon-hints.config.ts -g 'icon hints preserve keyboard focus' --workers=1 --retries=0 --reporter=list
docker cp "$s/icon-hints.config.ts" "$n":/app/e2e/
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
docker cp "$n":/app/test-results "$s/$r-$mode"

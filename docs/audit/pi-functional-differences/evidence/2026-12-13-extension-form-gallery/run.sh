#!/usr/bin/env bash
set -euo pipefail
s=$(cd "$(dirname "$0")" && pwd)
r=$1; n="aih-extension-visual-$r"
docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json \
  "ai-harness:v013-$r" node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test e2e/visual.spec.ts \
  -g 'visuelle du processus et des interactions' --config=playwright.config.ts --workers=1 --retries=0 --reporter=list,json
if ! docker start -a "$n" > "$s/$r-browser.log" 2>&1; then :; fi
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-browser.exit"
docker cp "$n":/app/test-results "$s/$r-browser"

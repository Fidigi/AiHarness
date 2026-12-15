#!/usr/bin/env bash
set -euo pipefail
s=$(cd "$(dirname "$0")" && pwd)
r=$1; mode=$2; name="aih-explorer-current-$r-$mode"
case $mode in
  before) set -- e2e/file-tabs.spec.ts -g 'forced colors distinguish';;
  controls) set -- e2e/file-tabs.spec.ts;;
  native) set -- e2e/file-previews-live.spec.ts;;
  gallery) set -- e2e/visual.spec.ts -g 'de l’explorer et du viewer';;
  *) exit 2;;
esac
docker create --name "$name" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 \
  -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json "ai-harness:v013-$r" \
  node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test "$@" \
  --config=playwright.config.ts --workers=1 --retries=0 --reporter=list,json
if [[ "$mode" == before ]]; then
  docker cp "$s/overlay.spec.ts" "$name":/app/e2e/file-tabs.spec.ts
fi
if ! docker start -a "$name" > "$s/$r-$mode.log" 2>&1; then :; fi
docker inspect -f '{{.State.ExitCode}}' "$name" > "$s/$r-$mode.exit"
docker cp "$name":/app/test-results "$s/$r-$mode"

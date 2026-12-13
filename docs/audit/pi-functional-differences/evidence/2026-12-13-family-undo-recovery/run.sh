#!/usr/bin/env bash
set -euo pipefail
s=$(cd "$(dirname "$0")" && pwd)
r=$1; mode=$2; name="aih-sidebar-conflict-recovery-$r-$mode"
case "$mode" in
  overlay|refresh) set -- e2e/sidebar-organisation-live.spec.ts -g 'stale family Undo';;
  browser) set -- e2e/sidebar-organisation-live.spec.ts;;
  *) exit 2;;
esac
docker create --name "$name" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 \
  -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json "ai-harness:v013-$r" \
  node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test "$@" --workers=1 --retries=0 --reporter=list,json
if [[ "$mode" == overlay ]]; then
  docker cp "$s/overlay.spec.ts" "$name":/app/e2e/sidebar-organisation-live.spec.ts
elif [[ "$mode" == refresh ]]; then
  docker cp "$s/refresh.spec.ts" "$name":/app/e2e/sidebar-organisation-live.spec.ts
fi
if ! docker start -a "$name" > "$s/$mode.log" 2>&1; then :; fi
docker inspect -f '{{.State.ExitCode}}' "$name" > "$s/$mode.exit"
docker cp "$name":/app/test-results "$s/$mode"

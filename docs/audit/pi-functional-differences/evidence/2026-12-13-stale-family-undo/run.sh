#!/usr/bin/env bash
set -euo pipefail
s=$(cd "$(dirname "$0")" && pwd)
r=$1; mode=$2
case "$mode" in
  browser) set -- node_modules/@playwright/test/cli.js test e2e/sidebar-organisation-live.spec.ts -g 'stale family Undo|visible transcript reads' --config=e2e/library-org.config.ts --workers=1 --retries=0 --reporter=list,json;;
  owners) set -- node_modules/vitest/vitest.mjs run packages/server/src/api/sidebar-http.test.ts packages/server/src/runtime/sidebar-state.test.ts packages/web/src/components/sidebar-organisation.test.ts --maxWorkers=1;;
  *) exit 2;;
esac
n="aih-stale-undo-$r-$mode"
docker create --name "$n" --network none --init --shm-size=1g -e CI=1 -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json \
  "ai-harness:v013-$r" node --no-maglev --no-turbofan "$@"
if [[ $mode == browser ]]; then docker cp "$s/library-org.config.ts" "$n":/app/e2e/; fi
if ! docker start -a "$n" > "$s/$r-$mode.log" 2>&1; then :; fi
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if [[ $mode == browser ]]; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

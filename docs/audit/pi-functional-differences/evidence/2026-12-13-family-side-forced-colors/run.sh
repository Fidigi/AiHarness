#!/usr/bin/env bash
set -euo pipefail
s=$(cd "$(dirname "$0")" && pwd)
r=$1; mode=$2; net=none
case "$mode" in
  browser) set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'native Family side marker' --config=e2e/settled.config.ts --workers=1 --retries=0 --reporter=list,json;;
  standard) net=aih-v013-composer-2057; set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'native Family side marker' --config=playwright.config.ts --workers=1 --retries=0 --reporter=list,json;;
  child) net=aih-v013-composer-2057; set -- node_modules/@playwright/test/cli.js test e2e/subagent-lifecycle-live.spec.ts -g 'saved child details return' --config=playwright.config.ts --workers=1 --retries=0 --reporter=list,json;;
  gallery) net=aih-v013-composer-2057; set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'visuelle du suivi des agents enfants' --config=playwright.config.ts --workers=1 --retries=0 --reporter=list,json;;
  owner) set -- node_modules/vitest/vitest.mjs run packages/server/src/api/side-chat-http.test.ts packages/web/src/components/sidebar-native-links.test.ts --maxWorkers=1;;
  *) exit 2;;
esac
n="aih-family-side-marker-$r-$mode"
docker create --name "$n" --network "$net" --init --shm-size=1g -e CI=1 -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json \
  "ai-harness:v013-$r" node --no-maglev --no-turbofan "$@"
if [[ $mode == browser ]]; then docker cp "$s/settled.config.ts" "$n":/app/e2e/; fi
if ! docker start -a "$n" > "$s/$r-$mode.log" 2>&1; then :; fi
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if [[ $mode != owner ]]; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

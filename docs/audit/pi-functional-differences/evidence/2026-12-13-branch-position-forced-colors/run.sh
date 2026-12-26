#!/usr/bin/env bash
set -euo pipefail
s=$(cd "$(dirname "$0")" && pwd)
r=$1; mode=$2
case "$mode" in
  browser) net=aih-v013-composer-2057; set -- node_modules/@playwright/test/cli.js test e2e/sessions.spec.ts -g 'branch position in forced colors|removed-checkout anchor marker'; config=playwright.config.ts;;
  native) net=none; set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'native history edit resends'; config=e2e/settled.config.ts;;
  owner) net=none; set -- node_modules/vitest/vitest.mjs run packages/core/src/sessions/session-branch-admission.test.ts --maxWorkers=1;;
  *) exit 2;;
esac
if [[ $mode != owner ]]; then set -- "$@" --config="$config" --workers=1 --retries=0 --reporter=list,json; fi
n="aih-branch-marker-$r-$mode"
docker create --name "$n" --network "$net" --init --shm-size=1g -e CI=1 -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json \
  "ai-harness:v013-$r" node --no-maglev --no-turbofan "$@"
if [[ $mode == native ]]; then docker cp "$s/settled.config.ts" "$n":/app/e2e/; fi
if ! docker start -a "$n" > "$s/$r-$mode.log" 2>&1; then :; fi
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if [[ $mode != owner ]]; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

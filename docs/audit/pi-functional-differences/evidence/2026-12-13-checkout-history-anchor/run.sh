#!/usr/bin/env bash
set -euo pipefail
s=$(cd "$(dirname "$0")" && pwd)
r=$1; mode=$2
case "$mode" in
  browser) net=aih-v013-composer-2057; set -- node_modules/@playwright/test/cli.js test e2e/sessions.spec.ts -g 'removed-checkout anchor marker|Conversation map targets'; config=playwright.config.ts;;
  native) net=none; set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'removed checkout retains read-only history'; config=e2e/settled.config.ts;;
  owners) net=none; set -- node_modules/vitest/vitest.mjs run packages/server/src/api/session-row-copy-http.test.ts packages/core/src/sessions/session-row-copy.test.ts --maxWorkers=1;;
  *) exit 2;;
esac
if [[ $mode != owners ]]; then set -- "$@" --config="$config" --workers=1 --retries=0 --reporter=list; fi
n="aih-checkout-anchor-$r-$mode"
docker create --name "$n" --network "$net" --init --shm-size=1g -e CI=1 "ai-harness:v013-$r" node --no-maglev --no-turbofan "$@"
if [[ $mode == native ]]; then docker cp "$s/settled.config.ts" "$n":/app/e2e/; fi
if ! docker start -a "$n" > "$s/$r-$mode.log" 2>&1; then :; fi
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if [[ $mode != owners ]]; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

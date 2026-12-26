#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=$2
net=aih-v013-composer-2057; n=aih-grouped-side-$r-$mode
case $mode in
  browser) set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'side draft survives (a second tab|visiting another conversation)|draft checkout transfer|native /side stays' --config=e2e/settled.config.ts --workers=1 --retries=0 --reporter=list,json;;
  http) net=none; set -- node_modules/vitest/vitest.mjs run side-chat-http.test.ts --maxWorkers=1;;
  *) exit 2;;
esac
docker create --name "$n" --network "$net" --init --shm-size=1g -e CI=1 -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json \
  "ai-harness:v013-$r" node --no-maglev --no-turbofan "$@"
if [[ $mode == browser ]]; then docker cp "$s/settled.config.ts" "$n":/app/e2e/; fi
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if [[ $mode == browser ]]; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

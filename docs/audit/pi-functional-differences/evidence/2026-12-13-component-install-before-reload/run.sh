#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=$2
n=aih-settings-reload-$r-$mode; net=none
case $mode in
  browser) set -- node_modules/@playwright/test/cli.js test e2e/interaction-live-boundary.spec.ts --config=e2e/component-package.config.ts --workers=1 --retries=0 --reporter=list,json;;
  owner) set -- node_modules/vitest/vitest.mjs run settings-locale.test.ts terminal-component-host.test.ts terminal-component-ownership.test.ts extension-execution-http.test.ts --maxWorkers=1;;
  *) exit 2;;
esac
docker create --name "$n" --network "$net" --init --shm-size=1g -e CI=1 -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json \
  "ai-harness:v013-$r" node --no-maglev --no-turbofan "$@"
if [[ $mode == browser ]]; then docker cp "$s/component-package.config.ts" "$n":/app/e2e/; fi
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if [[ $mode == browser ]]; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

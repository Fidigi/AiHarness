#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=$2; net=aih-v013-composer-2057
case $mode in
  browser) set -- node_modules/@playwright/test/cli.js test e2e/sessions.spec.ts -g 'Sidebar search targets' --workers=1 --retries=0 --reporter=list,json;;
  visual) set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'visuelle du cycle de vie des sessions' --workers=1 --retries=0 --reporter=list,json;;
  title) net=none; set -- node_modules/@playwright/test/cli.js test --config=e2e/session-title-production.config.ts --workers=1 --retries=0 --reporter=list,json;;
  *) exit 2;;
esac
n=aih-sidebar-current-$r-$mode
docker create --name "$n" --network "$net" --init --shm-size=1g -e CI=1 -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json \
  "ai-harness:v013-$r" node --no-maglev --no-turbofan "$@"
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
docker cp "$n":/app/test-results "$s/$r-$mode"

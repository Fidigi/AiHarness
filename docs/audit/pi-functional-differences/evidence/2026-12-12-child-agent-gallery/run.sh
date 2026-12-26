#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd)
r=$1; mode=$2
case $mode in
  gallery) set -- e2e/visual.spec.ts -g 'visuelle du suivi des agents enfants';;
  native) set -- e2e/subagent-lifecycle-live.spec.ts -g 'saved child details return';;
  *) exit 2;;
esac
n=aih-child-gallery-$r-$mode
docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 \
  -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json "ai-harness:v013-$r" \
  node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test "$@" --config=playwright.config.ts --workers=1 --retries=0 --reporter=list,json
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
docker cp "$n":/app/test-results "$s/$r-$mode"

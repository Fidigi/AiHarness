#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=$2
n=aih-questionnaire-withdraw-$r-$mode; cfg=settled.config.ts
case $mode in
  focused|focused-replay) set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'native tool questionnaire';;
  neighbors|neighbors-replay) set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'native expired SSE cursor|native side tool status|native side background settlement';;
  visual|visual-replay) cfg=written-files.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'interactions d’extension';;
  owners|owners-replay) set -- node_modules/vitest/vitest.mjs run runtime-interaction-queue.test.ts runtime-interaction-process.test.ts interaction-queue-http.test.ts extension-registry.test.ts --maxWorkers=1;;
  *) exit 2;;
esac
network=aih-v013-composer-2057
if [[ $mode == owners* ]]; then network=none; else set -- "$@" --config="e2e/$cfg" --workers=1 --retries=0 --reporter=list; fi
docker create --name "$n" --network "$network" --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan "$@"
if [[ $mode != owners* ]]; then docker cp "$s/$cfg" "$n":/app/e2e/; fi
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if [[ $mode != owners* ]]; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

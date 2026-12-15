#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=$2
n=aih-rejected-form-$r-$mode; cfg=settled.config.ts; network=aih-v013-composer-2057
case $mode in
  focused) set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'native tool questionnaire';;
  owners) network=none; set -- node_modules/vitest/vitest.mjs run interaction-queue-http.test.ts extension-registry.test.ts --maxWorkers=1;;
  visual) cfg=written-files.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'interactions d’extension';;
  *) exit 2;;
esac
if [[ $network != none ]]; then set -- "$@" --config="e2e/$cfg" --workers=1 --retries=0 --reporter=list; fi
docker create --name "$n" --network "$network" --init --shm-size=1g -e CI=1 "ai-harness:v013-$r" node --no-maglev --no-turbofan "$@"
if [[ $network != none ]]; then docker cp "$s/$cfg" "$n":/app/e2e/; fi
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if [[ $network != none ]]; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

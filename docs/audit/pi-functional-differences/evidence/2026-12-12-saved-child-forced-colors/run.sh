#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd)
r=$1; mode=$2; net=aih-v013-composer-2057
case $mode in
  focused) set -- e2e/subagent-lifecycle-live.spec.ts -g 'saved child details return';;
  neighbors) set -- e2e/subagent-lifecycle-live.spec.ts -g 'saved child preview shares|native child history above';;
  visual) set -- e2e/visual.spec.ts -g 'visuelle du suivi des agents enfants';;
  http) net=none; set -- node_modules/vitest/vitest.mjs run subagent-lifecycle-http.test.ts --maxWorkers=1;;
  *) exit 2;;
esac
if [[ $net != none ]]; then set -- node_modules/@playwright/test/cli.js test "$@" --config=playwright.config.ts --workers=1 --retries=0 --reporter=list; fi
n=aih-child-forced-$r-$mode
docker create --name "$n" --network "$net" --init --shm-size=1g -e CI=1 "ai-harness:v013-$r" node --no-maglev --no-turbofan "$@"
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if [[ $net != none ]]; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=$2
n=aih-component-peer-$r-$mode
case $mode in
  focused) cfg=component-package.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/interaction-live-boundary.spec.ts;;
  visual) cfg=written-files.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'interactions d’extension';;
  owners|whole-owners)
    cfg=''; set -- node_modules/vitest/vitest.mjs run terminal-component-host.test.ts terminal-component-ownership.test.ts extension-execution-http.test.ts --maxWorkers=1
    if [[ $mode == owners ]]; then set -- "$@" -t 'component'; fi;;
  *) exit 2;;
esac
if [[ -n $cfg ]]; then set -- "$@" --config="e2e/$cfg" --workers=1 --retries=0 --reporter=list; fi
docker create --name "$n" --network none --init --shm-size=1g -e CI=1 "ai-harness:v013-$r" node --no-maglev --no-turbofan "$@"
if [[ -n $cfg ]]; then docker cp "$s/$cfg" "$n":/app/e2e/; fi
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if [[ -n $cfg ]]; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

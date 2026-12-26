#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd)
r=$1; mode=$2
n=aih-command-conflicts-$r-$mode
network=none
case $mode in
  focused|focused-replay) cfg=component-package.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/interaction-live-boundary.spec.ts -g 'installed command collisions';;
  neighbors|neighbors-replay) cfg=component-package.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/interaction-live-boundary.spec.ts --grep-invert 'installed command collisions';;
  visual|visual-replay) network=aih-v013-composer-2057; cfg=written-files.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'interactions d’extension|palette de commandes';;
  owners|owners-replay) set -- node_modules/vitest/vitest.mjs run extension-registry.test.ts module-loader.test.ts extension-execution-http.test.ts --maxWorkers=1;;
  *) exit 2;;
esac
if [[ $mode != owners* ]]; then set -- "$@" --config="e2e/$cfg" --workers=1 --retries=0 --reporter=list; fi
docker create --name "$n" --network "$network" --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan "$@"
if [[ $mode != owners* ]]; then docker cp "$s/$cfg" "$n":/app/e2e/; fi
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if [[ $mode != owners* ]]; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

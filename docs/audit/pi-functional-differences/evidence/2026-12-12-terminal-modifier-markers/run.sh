#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=$2
n=aih-terminal-forced-$r-$mode; net=aih-v013-composer-2057
case $mode in
  focused) set -- e2e/terminal-controls.spec.ts -g 'owns one-shot modifiers|reveals only the current terminal strip';;
  native) set -- e2e/terminal-controls.spec.ts -g 'sends actual touch modifiers';;
  visual) set -- e2e/visual.spec.ts -g 'visuelle du terminal PTY';;
  owners) net=none; set -- node_modules/vitest/vitest.mjs run terminal-lifecycle-http.test.ts --maxWorkers=1;;
  *) exit 2;;
esac
if [[ $net != none ]]; then set -- node_modules/@playwright/test/cli.js test "$@" --config=playwright.config.ts --workers=1 --retries=0 --reporter=list; fi
docker create --name "$n" --network "$net" --init --shm-size=1g -e CI=1 "ai-harness:v013-$r" node --no-maglev --no-turbofan "$@"
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if [[ $net != none ]]; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd)
r=$1; mode=$2
n=aih-sdk-questionnaire-$r-$mode
image=ai-harness:v013-$r
case $mode in
  installed)
    set -- node_modules/vitest/vitest.mjs run tests/functional-parity/installed-executable.test.ts --maxWorkers=1 -t 'answers an authored tool questionnaire|enforces the Core API 2 utility removal|reserves installed Core startup and withdraws SDK pending prompts';;
  owners)
    set -- node_modules/vitest/vitest.mjs run agent-session.test.ts public-consumer.test.ts runtime-interaction-queue.test.ts extension-registry.test.ts --maxWorkers=1;;
  browser)
    set -- node_modules/@playwright/test/cli.js test e2e/interaction-live-boundary.spec.ts --config=e2e/component-package.config.ts --workers=1 --retries=0 --reporter=list;;
  *) exit 2;;
esac
docker create --name "$n" --network none --init --shm-size=1g -e CI=1 "$image" node --no-maglev --no-turbofan "$@"
if [[ $mode == browser ]]; then docker cp "$s/component-package.config.ts" "$n":/app/e2e/; fi
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if [[ $mode == browser ]]; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

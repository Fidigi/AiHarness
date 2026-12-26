#!/usr/bin/env bash
set -eu
lot=$(cd -- "$(dirname -- "$0")" && pwd)
image=ai-harness:v013-79e8dd6e
cd "$lot/archive"
status=0
make typecheck IMAGE_TYPECHECK="$image" PLANTUML_OFFLINE=1 > "$lot/typecheck.log" 2>&1 || status=$?
printf '%s\n' "$status" > "$lot/typecheck.exit"
status=0
make build-test IMAGE_TEST="$image" PLANTUML_OFFLINE=1 > "$lot/build.log" 2>&1 || status=$?
printf '%s\n' "$status" > "$lot/build.exit"
for mode in browser owner; do
  name=aih-component-stale-key-$mode
  if [[ $mode == browser ]]; then
    set -- node_modules/@playwright/test/cli.js test e2e/interaction-live-boundary.spec.ts --config=e2e/component-package.config.ts --workers=1 --retries=0 --reporter=list,json
  else
    set -- node_modules/vitest/vitest.mjs run settings-locale.test.ts terminal-component-host.test.ts terminal-component-ownership.test.ts extension-execution-http.test.ts --maxWorkers=1
  fi
  docker create --name "$name" --network none --init --shm-size=1g -e CI=1 -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json "$image" node --no-maglev --no-turbofan "$@"
  if [[ $mode == browser ]]; then docker cp "$lot/component-package.config.ts" "$name":/app/e2e/; fi
  docker start "$name"
done
for mode in browser owner; do
  name=aih-component-stale-key-$mode
  docker wait "$name" > "$lot/$mode.exit"
  docker logs "$name" > "$lot/$mode.log" 2>&1
  docker inspect -f 'name={{.Name}} image={{.Image}} network={{.HostConfig.NetworkMode}} state={{json .State}}' "$name" > "$lot/$mode.state"
  if [[ $mode == browser ]]; then docker cp "$name":/app/test-results "$lot/$mode"; fi
done

#!/usr/bin/env bash
set -eu
lot=$(cd -- "$(dirname -- "$0")" && pwd)
image=ai-harness:v013-a8036dc2
cd "$lot/archive"
status=0
make typecheck IMAGE_TYPECHECK="$image" PLANTUML_OFFLINE=1 > "$lot/typecheck.log" 2>&1 || status=$?
printf '%s\n' "$status" > "$lot/typecheck.exit"
status=0
make build-test IMAGE_TEST="$image" PLANTUML_OFFLINE=1 > "$lot/build.log" 2>&1 || status=$?
printf '%s\n' "$status" > "$lot/build.exit"
name=aih-parallel-settled-visible-frozen
docker create --name "$name" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json "$image" node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts --grep 'parallel worktrees:' --workers=1 --retries=0 --reporter=list,json
docker start "$name"
docker wait "$name" > "$lot/frozen.exit"
docker logs "$name" > "$lot/frozen.log" 2>&1
docker inspect -f 'name={{.Name}} image={{.Image}} network={{.HostConfig.NetworkMode}} state={{json .State}}' "$name" > "$lot/frozen.state"
docker cp "$name":/app/test-results "$lot/frozen"

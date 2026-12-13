#!/usr/bin/env bash
set -eu
lot=$(cd -- "$(dirname -- "$0")" && pwd)
image=ai-harness:v013-93a8b015
cd "$lot/archive"
status=0
make typecheck IMAGE_TYPECHECK="$image" PLANTUML_OFFLINE=1 > "$lot/typecheck.log" 2>&1 || status=$?
printf '%s\n' "$status" > "$lot/typecheck.exit"
status=0
make build-test IMAGE_TEST="$image" PLANTUML_OFFLINE=1 > "$lot/build.log" 2>&1 || status=$?
printf '%s\n' "$status" > "$lot/build.exit"
name=aih-component-stale-cancel-owner
docker create --name "$name" --network none --init -e CI=1 "$image" node --no-maglev --no-turbofan node_modules/vitest/vitest.mjs run settings-locale.test.ts terminal-component-host.test.ts terminal-component-ownership.test.ts extension-execution-http.test.ts --maxWorkers=1
docker start "$name"
docker wait "$name" > "$lot/owner.exit"
docker logs "$name" > "$lot/owner.log" 2>&1
docker inspect -f 'name={{.Name}} image={{.Image}} network={{.HostConfig.NetworkMode}} state={{json .State}}' "$name" > "$lot/owner.state"

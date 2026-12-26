#!/usr/bin/env bash
set -eu
lot=$(cd "$(dirname "$0")" && pwd)
run=$1; image=$2; shift 2
name=aih-new09-$run
trap 'docker rm -f "$name" >/dev/null 2>&1 || :; docker network rm "$name" >/dev/null 2>&1 || :' EXIT
docker network create --internal "$name" > "$lot/$run.network"
docker create --name "$name" --network "$name" --init --shm-size=1g -e CI=1 -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json "$image" node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test --config=e2e/queue.config.ts --workers=1 --retries=0 --reporter=list,json "$@" > "$lot/$run.container"
docker cp "$lot/queue.config.ts" "$name":/app/e2e/
if [[ -n ${OVERLAY:-} ]]; then docker cp "$OVERLAY" "$name":/app/e2e/conversation-live.spec.ts; fi
docker start "$name" >/dev/null; docker wait "$name" > "$lot/$run.exit"; docker logs "$name" > "$lot/$run.log" 2>&1
docker inspect -f 'image={{.Image}} network={{.HostConfig.NetworkMode}} state={{json .State}}' "$name" > "$lot/$run.state"
docker cp "$name":/app/test-results "$lot/$run" || :
exit "$(<"$lot/$run.exit")"

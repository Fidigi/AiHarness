#!/usr/bin/env bash
set -eu
lot=$(cd "$(dirname "$0")" && pwd)
sha=$1; run=$sha-owners${2:+-$2}; name=aih-new09-$run
docker create --name "$name" --network none --init -e CI=1 "ai-harness:v013-$sha" node --no-maglev --no-turbofan node_modules/vitest/vitest.mjs run --maxWorkers=1 \
  packages/core/src/agent/message-queue.test.ts packages/core/src/agent/runtime-queue-delivery.test.ts packages/core/src/agent/runtime-settlement.test.ts \
  packages/core/src/agent/runtime-host-control.test.ts packages/core/src/agent/runtime-prestart.test.ts \
  packages/core/src/extensions/session-compaction-hooks.test.ts packages/core/src/sdk/session-compaction-lifecycle.test.ts \
  packages/server/src/config/config-store.test.ts packages/server/src/api/basic-web-auth-http.test.ts \
  packages/server/src/api/agent-event-backpressure.test.ts packages/server/src/api/extension-execution-http.test.ts \
  packages/web/src/services/api.test.ts > "$lot/$run.container"
trap 'docker rm -f "$name" >/dev/null 2>&1 || :' EXIT
docker start "$name" >/dev/null; docker wait "$name" > "$lot/$run.exit"; docker logs "$name" > "$lot/$run.log" 2>&1
docker inspect -f 'image={{.Image}} network={{.HostConfig.NetworkMode}} state={{json .State}}' "$name" > "$lot/$run.state"
exit "$(<"$lot/$run.exit")"

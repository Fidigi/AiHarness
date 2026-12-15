#!/usr/bin/env bash
set -euo pipefail
s=$(cd "$(dirname "$0")" && pwd)
r=$1; mode=$2; name="aih-child-retirement-$mode"
shift 2
docker create --name "$name" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 \
  -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json "ai-harness:v013-$r" \
  node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test e2e/subagent-lifetime.spec.ts \
  --workers=1 --retries=0 --reporter=list,json "$@"
if [[ "$mode" == overlay ]]; then
  docker cp "$s/initial.spec.ts" "$name":/app/e2e/subagent-lifetime.spec.ts
elif [[ "$mode" == no-abort ]]; then
  docker cp "$s/fe4b1cd3.spec.ts" "$name":/app/e2e/subagent-lifetime.spec.ts
  docker cp "$s/ChildHistoryPanel.no-abort.tsx" "$name":/app/packages/web/src/components/ChildHistoryPanel.tsx
elif [[ "$mode" == preview* ]]; then
  docker cp "$s/child-history-preview.config.ts" "$name":/app/child-history-preview.config.ts
fi
if ! docker start -a "$name" > "$s/$mode.log" 2>&1; then :; fi
docker inspect -f '{{.State.ExitCode}}' "$name" > "$s/$mode.exit"
docker cp "$name":/app/test-results "$s/$mode"

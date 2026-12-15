#!/usr/bin/env bash
set -euo pipefail
s=$(cd "$(dirname "$0")" && pwd)
r=$1; edge=$2; name="aih-inline-suggestions-$r-ordinary"
docker create --name "$name" --network none --init --shm-size=1g -e CI=1 -e INLINE_EDGE_WIDTH="$edge" \
  -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json "ai-harness:v013-$r" \
  node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test e2e/chat.spec.ts \
  --config=child-history-preview.config.ts -g 'inline suggestions keep' --workers=1 --retries=0 --reporter=list,json
docker cp "$s/ordinary.spec.ts" "$name":/app/e2e/chat.spec.ts
docker cp "$s/child-history-preview.config.ts" "$name":/app/child-history-preview.config.ts
if ! docker start -a "$name" > "$s/$r-ordinary.log" 2>&1; then :; fi
docker inspect -f '{{.State.ExitCode}}' "$name" > "$s/$r-ordinary.exit"
docker cp "$name":/app/test-results "$s/$r-ordinary"

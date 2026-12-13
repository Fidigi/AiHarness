#!/usr/bin/env bash
set -euo pipefail
s=$(cd "$(dirname "$0")" && pwd)
r=$1; mode=$2; name="aih-inline-suggestions-$r-$mode"
case "$mode" in
  before|overlay) set -- e2e/chat.spec.ts -g 'inline suggestions keep';;
  chat) set -- e2e/chat.spec.ts;;
  gallery) set -- e2e/visual.spec.ts -g 'visuelle du pilotage et des commandes|visuelle de la palette globale';;
  *) exit 2;;
esac
docker create --name "$name" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 \
  -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json "ai-harness:v013-$r" \
  node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test "$@" --workers=1 --retries=0 --reporter=list,json
if [[ "$mode" == before || "$mode" == overlay ]]; then
  docker cp "$s/overlay.spec.ts" "$name":/app/e2e/chat.spec.ts
fi
if [[ "$mode" == overlay ]]; then
  docker cp "$s/agent.css" "$name":/app/packages/web/src/agent.css
  docker cp "$s/ChatView.tsx" "$name":/app/packages/web/src/components/ChatView.tsx
fi
if ! docker start -a "$name" > "$s/$r-$mode.log" 2>&1; then :; fi
docker inspect -f '{{.State.ExitCode}}' "$name" > "$s/$r-$mode.exit"
docker cp "$name":/app/test-results "$s/$r-$mode"

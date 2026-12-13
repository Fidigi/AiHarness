#!/usr/bin/env bash
set -euo pipefail
s=$(cd "$(dirname "$0")" && pwd)
r=$1; mode=$2; name="aih-parallel-archive-$r-$mode"
case "$mode" in
  overlay|combined) set -- e2e/conversation-live.spec.ts -g 'parallel worktrees:' ;;
  sidebar) set -- e2e/sidebar-organisation-live.spec.ts -g 'stale family Undo' ;;
  *) exit 2 ;;
esac
docker create --name "$name" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 \
  -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json "ai-harness:v013-$r" \
  node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test "$@" --workers=1 --retries=0 --reporter=list,json
if [[ "$mode" == overlay ]]; then
  docker cp "$s/initial.spec.ts" "$name":/app/e2e/conversation-live.spec.ts
fi
if ! docker start -a "$name" > "$s/$mode.log" 2>&1; then :; fi
docker inspect -f '{{.State.ExitCode}} {{.State.OOMKilled}}' "$name" > "$s/$mode.state"
docker cp "$name":/app/test-results "$s/$mode"

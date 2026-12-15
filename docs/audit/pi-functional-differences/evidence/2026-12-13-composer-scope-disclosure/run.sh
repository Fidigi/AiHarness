#!/usr/bin/env bash
set -euo pipefail
s=$(cd "$(dirname "$0")" && pwd)
r=$1; mode=$2; name="aih-scope-disclosure-$r-$mode"
case "$mode" in
  chat) set -- e2e/chat.spec.ts ;;
  defaults) set -- e2e/defaults.spec.ts -g 'composer capability and scope' ;;
  *) exit 2 ;;
esac
docker create --name "$name" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 \
  -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json "ai-harness:v013-$r" \
  node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test "$@" --workers=1 --retries=0 --reporter=list,json
if ! docker start -a "$name" > "$s/$mode.log" 2>&1; then :; fi
docker inspect -f '{{.State.ExitCode}}' "$name" > "$s/$mode.exit"
docker cp "$name":/app/test-results "$s/$mode"

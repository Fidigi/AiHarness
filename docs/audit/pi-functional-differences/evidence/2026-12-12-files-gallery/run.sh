#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=$2
n=aih-files-gallery-$mode-$r
case $mode in
  standard) set -- e2e/visual.spec.ts -g 'de l’explorer et du viewer';;
  controls) set -- e2e/file-tabs.spec.ts;;
  *) exit 2;;
esac
docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=true \
  -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/gallery.json "ai-harness:v013-$r" \
  node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test "$@" \
  --config=playwright.config.ts --workers=1 --retries=0 --reporter=list,json
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
docker cp "$n":/app/test-results "$s/$r-$mode"

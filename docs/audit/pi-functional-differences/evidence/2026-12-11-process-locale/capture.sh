#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1
n=aih-process-locale-$r-capture
mkdir -p "$s/overlay" "$s/$r-capture"
awk '/^      if \(fr\) await page.screenshot\(\{ path: testInfo.outputPath\(`\$\{scenario.name\}.png`\)/ { capture=1; sub("if \\(fr\\) ", ""); print; next } capture && /^      \}\);/ {capture=0; next} !capture {print}' "$s/archive-$r/e2e/visual.spec.ts" > "$s/overlay/visual.spec.ts"
docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test -c e2e/notice-touch.config.ts e2e/visual.spec.ts -g 'garde modèle, usage et fichiers écrits lisibles' --workers=1 --retries=0 --reporter=list
docker cp "$s/notice-touch.config.ts" "$n":/app/e2e/
docker cp "$s/overlay/visual.spec.ts" "$n":/app/e2e/
docker start -a "$n" > "$s/$r-capture.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-capture.exit"
docker cp "$n":/app/test-results/. "$s/$r-capture/"

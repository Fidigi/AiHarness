#!/usr/bin/env bash
set -eu
s=$(dirname "$0"); r=$1; state=$2
n=aih-metadata-locale-$state-capture
mkdir -p "$s/overlay-$state" "$s/$state-capture"
if test "$state" = before; then
  awk '/^      const usage = metadata.getByText/ { omit=1 } /^      const writtenFile = page.locator/ { omit=0 } !omit { print }' "$s/visual-capture-source.ts" > "$s/overlay-$state/base.ts"
else
  cp "$s/visual-capture-source.ts" "$s/overlay-$state/base.ts"
fi
awk '/^      if \(fr\) await page.screenshot\(\{ path: testInfo.outputPath\(`\$\{scenario.name\}.png`\)/ { capture=1; sub("if \\(fr\\) ", ""); print; next } capture && /^      \}\);/ {capture=0; next} !capture {print}' "$s/overlay-$state/base.ts" > "$s/overlay-$state/visual.spec.ts"
docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test -c e2e/notice-touch.config.ts e2e/visual.spec.ts -g 'garde modèle, usage et fichiers écrits lisibles' --workers=1 --retries=0 --reporter=list
docker cp "$s/notice-touch.config.ts" "$n":/app/e2e/
docker cp "$s/overlay-$state/visual.spec.ts" "$n":/app/e2e/
docker start -a "$n" > "$s/$state-capture.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$state-capture.exit"
docker cp "$n":/app/test-results/. "$s/$state-capture/"

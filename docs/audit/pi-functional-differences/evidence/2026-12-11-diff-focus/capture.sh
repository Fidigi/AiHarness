#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; source=$2
n=aih-diff-focus-$r-pending
mkdir -p "$s/overlay-$r" "$s/$r-pending"
awk '/^        await expect\(reader.getByRole\(\047status\047\)\).toHaveText\(fr \? \047Chargement du fichier/ { print; print "        await page.mouse.move(0, height - 1);"; print "        await page.screenshot({ path: testInfo.outputPath(\047pending-diff.png\047), animations: \047disabled\047, caret: \047hide\047 });"; next } { print }' "$source" > "$s/overlay-$r/files.spec.ts"
docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test -c e2e/written-files.config.ts e2e/files.spec.ts -g 'reports and explicitly retries a failed diff' --workers=1 --retries=0 --reporter=list
docker cp "$s/written-files.config.ts" "$n":/app/e2e/
docker cp "$s/overlay-$r/files.spec.ts" "$n":/app/e2e/
docker start -a "$n" > "$s/$r-pending.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-pending.exit"
docker cp "$n":/app/test-results/. "$s/$r-pending/"

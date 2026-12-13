#!/usr/bin/env bash
set -euo pipefail
s=$(cd "$(dirname "$0")" && pwd)
r=$1; mode=$2
case "$mode" in
  focused) file=e2e/keyboard-responsive.spec.ts; pattern='palette forced-colors selection|Palette globale et raccourcis';;
  gallery) file=e2e/visual.spec.ts; pattern='Régression visuelle de la palette globale';;
  axe) file=e2e/accessibility.spec.ts; pattern='piège puis restaure le focus de la palette';;
  *) exit 2;;
esac
n="aih-palette-$r-$mode"
docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 "ai-harness:v013-$r" \
  node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test "$file" -g "$pattern" \
  --config=playwright.config.ts --workers=1 --retries=0 --reporter=list,json
if ! docker start -a "$n" > "$s/$r-$mode.log" 2>&1; then :; fi
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
docker cp "$n":/app/test-results "$s/$r-$mode"

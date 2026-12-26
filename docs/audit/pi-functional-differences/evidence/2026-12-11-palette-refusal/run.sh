#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; cd "$s/archive-$r"
while ! test -s "$s/$r-build.exit"; do sleep 2; done
test "$(head -1 "$s/$r-build.exit")" = 0
for mode in assets neighbors; do
  n=aih-palette-import-$r-$mode
  case $mode in
    assets) set -- -c e2e/workspace-asset-load.config.ts e2e/workspace-asset-load.spec.ts;;
    neighbors) set -- -c e2e/verification.config.ts -g 'garde recherche et focus lisibles|Palette globale et raccourcis|piège puis restaure le focus de la palette';;
  esac
  docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test "$@" --workers=1 --retries=0 --reporter=list
  if test "$mode" = neighbors; then docker cp "$s/verification.config.ts" "$n":/app/e2e/; fi
  (docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :; docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
    if test "$mode" = assets; then mkdir "$s/$r-$mode"; docker cp "$n":/app/test-results/. "$s/$r-$mode/"; fi) </dev/null >/dev/null 2>&1 &
done
set +e
make typecheck IMAGE_TEST=ai-harness:v013-$r CONTAINER_PREFIX=aih-palette-import-$r PLANTUML_OFFLINE=1 > "$s/$r-typecheck.log" 2>&1
echo $? > "$s/$r-typecheck.exit"

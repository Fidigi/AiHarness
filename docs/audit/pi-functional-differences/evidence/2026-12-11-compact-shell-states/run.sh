#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; cd "$s/archive-$r"
while ! test -s "$s/$r-build.exit"; do sleep 2; done
test "$(head -1 "$s/$r-build.exit")" = 0
for mode in states toolbar visual native owners; do
  n=aih-shell-state-$r-$mode; cfg=notice-touch.config.ts
  case $mode in
    states) set -- node_modules/@playwright/test/cli.js test e2e/keyboard-responsive.spec.ts -g 'compact shell states';;
    toolbar) set -- node_modules/@playwright/test/cli.js test e2e/keyboard-responsive.spec.ts -g 'complete conversation toolbar|wide conversation toolbar|Short landscape workspace';;
    visual) set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'garde la création bornée et le gestionnaire hôte lisibles|garde les files et la commande lisibles';;
    native) cfg=shell-owners.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/sidebar-organisation-live.spec.ts e2e/workspaces.spec.ts -g 'durable sidebar families and projects|parcourt, annule et restaure un workspace|keeps selection separate';;
    owners) set -- node_modules/vitest/vitest.mjs run sidebar-organisation.test.ts sidebar-native-links.test.ts preferences.test.ts escape-stack.test.ts --maxWorkers=1;;
  esac
  if test "$mode" != owners; then set -- "$@" --config="e2e/$cfg" --workers=1 --retries=0 --reporter=list; fi
  docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan "$@"
  if test "$mode" != owners; then docker cp "$s/$cfg" "$n":/app/e2e/; fi
  (docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :; docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
    if test "$mode" = states; then mkdir "$s/$r-$mode"; docker cp "$n":/app/test-results/. "$s/$r-$mode/"; fi) </dev/null >/dev/null 2>&1 &
done
set +e
make typecheck IMAGE_TEST=ai-harness:v013-$r CONTAINER_PREFIX=aih-shell-state-$r PLANTUML_OFFLINE=1 > "$s/$r-typecheck.log" 2>&1
echo $? > "$s/$r-typecheck.exit"

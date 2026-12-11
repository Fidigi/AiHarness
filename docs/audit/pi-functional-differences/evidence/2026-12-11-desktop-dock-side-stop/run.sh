#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; cd "$s/archive-$r"
while ! test -s "$s/$r-build.exit"; do sleep 2; done
test "$(head -1 "$s/$r-build.exit")" = 0
for mode in controls native models owners visual assets; do
  n=aih-dock-side-stop-$r-$mode; cfg=terminal-dock.config.ts
  case $mode in
    controls) set -- node_modules/@playwright/test/cli.js test e2e/terminal-controls.spec.ts -g 'current terminal strip|independent native terminal presentation|owns one-shot modifiers|disables pending/disconnected|same live xterm|denied storage|aligns the open terminal';;
    native) set -- node_modules/@playwright/test/cli.js test e2e/terminal-lifecycle-live.spec.ts;;
    models) cfg=settled.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'native model Stop with Files|native phone pending queue|native phone model and dock|native long reply above dock|native side drafts above the dock|side draft survives visiting another conversation|native /side stays beside a live parent';;
    owners) set -- node_modules/vitest/vitest.mjs run terminal-controls.test.ts terminal-lifecycle-http.test.ts terminal-runtime.test.ts escape-stack.test.ts useMobileKeyboard.test.ts mobileKeyboardStyles.test.ts runtime-queue-delivery.test.ts --maxWorkers=1;;
    visual) cfg=written-files.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'garde les files et la commande lisibles';;
    assets) cfg=workspace-asset-load.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/workspace-asset-load.spec.ts -g 'closed production pane|desktop saved default-open|file-link intent|commit-phase open-file|delayed production|late production load';;
  esac
  if test "$mode" != owners; then set -- "$@" --config="e2e/$cfg" --workers=1 --retries=0 --reporter=list; fi
  docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan "$@"
  if test "$mode" != owners && test "$mode" != assets; then docker cp "$s/$cfg" "$n":/app/e2e/; fi
  (docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :; docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
    if test "$mode" = native || test "$mode" = models; then mkdir "$s/$r-$mode"; docker cp "$n":/app/test-results/. "$s/$r-$mode/"; fi) </dev/null >/dev/null 2>&1 &
done
set +e
make typecheck IMAGE_TEST=ai-harness:v013-$r CONTAINER_PREFIX=aih-dock-side-stop-$r PLANTUML_OFFLINE=1 > "$s/$r-typecheck.log" 2>&1
echo $? > "$s/$r-typecheck.exit"

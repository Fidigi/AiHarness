#!/usr/bin/env bash
set -eu
s=$(dirname "$0"); r=$1; cd "$s/archive-$r"
while ! test -s "$s/$r-build.exit"; do sleep 2; done
test "$(head -1 "$s/$r-build.exit")" = 0
for mode in display visual details neighbors native owners; do
  n=aih-info-copy-touch-$r-$mode; cfg=written-files.config.ts
  case $mode in
    display) set -- node_modules/@playwright/test/cli.js test e2e/keyboard-responsive.spec.ts -g 'information close target|context disclosure target' ;;
    visual) set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'affiche les métriques sans débordement|garde les files et la commande lisibles';;
    details) cfg=context-chat.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/chat.spec.ts -g 'affiche le prompt et les outils exacts';;
    neighbors) set -- node_modules/@playwright/test/cli.js test e2e/keyboard-responsive.spec.ts -g 'layout .* sans débordement|keeps chat controls reachable|wide conversation toolbar';;
    native) cfg=settled.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'prompt inspection separates|family opens the empty native side pane|native Information download';;
    owners) set -- node_modules/vitest/vitest.mjs run escape-stack.test.ts services/keyboard.test.ts settings-locale.test.ts credential-privacy-http.test.ts --maxWorkers=1;;
  esac
  if test "$mode" != owners; then set -- "$@" --config="e2e/$cfg" --workers=1 --retries=0 --reporter=list; fi
  docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan "$@"
  if test "$mode" != owners; then docker cp "$s/$cfg" "$n":/app/e2e/; fi
  (docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :; docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
    if test "$mode" = native || test "$mode" = display; then mkdir "$s/$r-$mode"; docker cp "$n":/app/test-results/. "$s/$r-$mode/"; fi) </dev/null >/dev/null 2>&1 &
done
set +e
make typecheck IMAGE_TEST=ai-harness:v013-$r CONTAINER_PREFIX=aih-info-copy-touch-$r PLANTUML_OFFLINE=1 > "$s/$r-typecheck.log" 2>&1
echo $? > "$s/$r-typecheck.exit"

#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; cd "$s/archive-$r"
while ! test -s "$s/$r-build.exit"; do sleep 2; done
test "$(head -1 "$s/$r-build.exit")" = 0
for mode in native history transfer display responsive visual owners; do
  n=aih-transcript-closure-$r-$mode; cfg=settled.config.ts
  case $mode in
    native) set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'native rich reading|native partial provider error|native large stream|native long reply above dock|native historical selection';;
    history) set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'native history search, branch|native history edit';;
    transfer) cfg=compact.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/chat.spec.ts -g 'regroupe raisonnement et outils|identifie les appels MCP|rend Markdown, tableau';;
    display) cfg=process-display.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/process-display.spec.ts;;
    responsive) cfg=notice-touch.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/keyboard-responsive.spec.ts -g 'saved diagnostic stays readable|selection edge|history paging target';;
    visual) cfg=notice-touch.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'garde modèle, usage et fichiers écrits lisibles|garde la mini-carte et les fenêtres lisibles|garde processus, ANSI et formulaire déclaratif lisibles';;
    owners) set -- node_modules/vitest/vitest.mjs run history-reading.test.ts markdown-semantics.test.ts markdown-reference-rendering.test.ts markdown-snapshot.test.ts session-pagination.test.ts session-row-copy-http.test.ts --maxWorkers=1;;
  esac
  if test "$mode" != owners; then set -- "$@" --config="e2e/$cfg" --workers=1 --retries=0 --reporter=list; fi
  docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan "$@"
  if test "$mode" != owners; then docker cp "$s/$cfg" "$n":/app/e2e/; fi
  if test "$mode" = display; then docker cp "$s/process-display.spec.ts" "$n":/app/e2e/; fi
  (docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :; docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
    case $mode in
      display) mkdir "$s/$r-$mode"; for profile in mobile-light mobile-dark desktop-light desktop-dark; do docker cp "$n":/tmp/process-$profile.png "$s/$r-$mode/" || :; done;;
      native|history|responsive|visual) mkdir "$s/$r-$mode"; docker cp "$n":/app/test-results/. "$s/$r-$mode/";;
    esac) </dev/null >/dev/null 2>&1 &
done
set +e
make typecheck IMAGE_TEST=ai-harness:v013-$r CONTAINER_PREFIX=aih-transcript-closure-$r PLANTUML_OFFLINE=1 > "$s/$r-typecheck.log" 2>&1
echo $? > "$s/$r-typecheck.exit"

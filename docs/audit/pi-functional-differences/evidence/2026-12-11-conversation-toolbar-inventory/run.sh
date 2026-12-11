#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; cd "$s/archive-$r"
while ! test -s "$s/$r-build.exit"; do sleep 2; done
test "$(head -1 "$s/$r-build.exit")" = 0
for mode in inventory responsive visual native compact owners; do
  n=aih-toolbar-closure-$r-$mode; cfg=notice-touch.config.ts
  case $mode in
    inventory) set -- node_modules/@playwright/test/cli.js test e2e/keyboard-responsive.spec.ts -g 'complete conversation toolbar';;
    responsive) set -- node_modules/@playwright/test/cli.js test e2e/keyboard-responsive.spec.ts -g 'wide conversation toolbar|Narrow child toolbar|information close target|context disclosure target|Short landscape workspace';;
    visual) set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'garde la mini-carte et les fenêtres lisibles|garde les files et la commande lisibles';;
    native) cfg=settled.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'native model Stop with Files|native phone model and dock|native historical selection|native side drafts above the dock';;
    compact) cfg=compact.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/chat.spec.ts -g 'annule une compaction';;
    owners) set -- node_modules/vitest/vitest.mjs run escape-stack.test.ts settings-locale.test.ts runtime-queue-delivery.test.ts side-chat-http.test.ts --maxWorkers=1;;
  esac
  if test "$mode" != owners; then set -- "$@" --config="e2e/$cfg" --workers=1 --retries=0 --reporter=list; fi
  docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan "$@"
  if test "$mode" != owners; then docker cp "$s/$cfg" "$n":/app/e2e/; fi
  (docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :; docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
    if test "$mode" = inventory || test "$mode" = native || test "$mode" = responsive; then mkdir "$s/$r-$mode"; docker cp "$n":/app/test-results/. "$s/$r-$mode/"; fi) </dev/null >/dev/null 2>&1 &
done
set +e
make typecheck IMAGE_TEST=ai-harness:v013-$r CONTAINER_PREFIX=aih-toolbar-closure-$r PLANTUML_OFFLINE=1 > "$s/$r-typecheck.log" 2>&1
echo $? > "$s/$r-typecheck.exit"

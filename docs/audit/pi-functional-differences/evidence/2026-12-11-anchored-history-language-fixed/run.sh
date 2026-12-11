#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=$2
while ! test -s "$s/$r-build.exit"; do sleep 2; done
test "$(head -1 "$s/$r-build.exit")" = 0
n=aih-anchor-effect-$r-$mode; cfg=history-locale.config.ts
case $mode in
  language|language-replay) set -- node_modules/@playwright/test/cli.js test e2e/sessions.spec.ts -g 'pending anchored history while changing language';;
  history) set -- node_modules/@playwright/test/cli.js test e2e/sessions.spec.ts -g 'Conversation map targets|omitted history target|charge un historique long|lecture virtualisée';;
  native) cfg=settled.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'native late (before|around) page|native history search, branch|native virtual history above dock';;
  visual) cfg=history-visual.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'garde la mini-carte et les fenêtres lisibles|garde les files et la commande lisibles';;
  owners) set -- node_modules/vitest/vitest.mjs run session-pagination.test.ts settings-locale.test.ts history-reading.test.ts --maxWorkers=1;;
  *) exit 2;;
esac
if test "$mode" != owners; then set -- "$@" --config="e2e/$cfg" --workers=1 --retries=0 --reporter=list; fi
docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan "$@"
if test "$mode" != owners; then docker cp "$s/$cfg" "$n":/app/e2e/; fi
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if test "$mode" != owners; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=$2
while ! test -s "$s/$r-build.exit"; do sleep 2; done
test "$(head -1 "$s/$r-build.exit")" = 0
n=aih-info-retouch-$r-$mode; cfg=written-files.config.ts
case $mode in
  focused|focused-replay) set -- node_modules/@playwright/test/cli.js test e2e/keyboard-responsive.spec.ts -g 'information close target';;
  context) set -- node_modules/@playwright/test/cli.js test e2e/keyboard-responsive.spec.ts -g 'context disclosure target|context panel replacement';;
  visual) set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'affiche les métriques sans débordement|garde les files et la commande lisibles';;
  native|native-replay) cfg=settled.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'native Information download';;
  owners) set -- node_modules/vitest/vitest.mjs run escape-stack.test.ts services/keyboard.test.ts settings-locale.test.ts --maxWorkers=1;;
  *) exit 2;;
esac
if test "$mode" != owners; then set -- "$@" --config="e2e/$cfg" --workers=1 --retries=0 --reporter=list; fi
docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan "$@"
if test "$mode" != owners; then docker cp "$s/$cfg" "$n":/app/e2e/; fi
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if test "$mode" != owners; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

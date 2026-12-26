#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=$2
while ! test -s "$s/$r-build.exit"; do sleep 2; done
test "$(head -1 "$s/$r-build.exit")" = 0
n=aih-composer-visible-$r-$mode; cfg=composer-defaults.config.ts
case $mode in
  focused) set -- node_modules/@playwright/test/cli.js test e2e/defaults.spec.ts -g 'composer capability and scope';;
  defaults) set -- node_modules/@playwright/test/cli.js test e2e/defaults.spec.ts -g 'saves independent composer defaults|blocks unreadable defaults';;
  responsive) cfg=responsive.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/keyboard-responsive.spec.ts e2e/mobile-keyboard.spec.ts -g 'composer model target|keyboard signals preserve chat controls';;
  native|native-replay) cfg=settled.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'draft checkout transfer keeps model|native model Stop with Files';;
  visual) cfg=responsive.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'garde les files et la commande lisibles';;
  owners) set -- node_modules/vitest/vitest.mjs run configuration-defaults.test.ts runtime/model-catalog.test.ts mobileKeyboardStyles.test.ts settings-locale.test.ts --maxWorkers=1;;
  *) exit 2;;
esac
if test "$mode" != owners; then set -- "$@" --config="e2e/$cfg" --workers=1 --retries=0 --reporter=list; fi
docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan "$@"
if test "$mode" != owners; then docker cp "$s/$cfg" "$n":/app/e2e/; fi
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if test "$mode" != owners; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

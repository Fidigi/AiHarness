#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=$2
n=aih-visible-side-dock-$r-$mode; cfg=settled.config.ts
case $mode in
  focused|focused-replay) set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'native side drafts above the dock';;
  neighbors|neighbors-replay) set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'native side Stop in short landscape|native model Stop with Files';;
  terminals|terminals-replay) cfg=terminal-dock.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/terminal-lifecycle-live.spec.ts;;
  visual|visual-replay) cfg=written-files.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'garde les files et la commande lisibles';;
  owners) set -- node_modules/vitest/vitest.mjs run side-chat-http.test.ts terminal-lifecycle-http.test.ts terminal-runtime.test.ts escape-stack.test.ts mobileKeyboardStyles.test.ts --maxWorkers=1;;
  *) exit 2;;
esac
if test "$mode" != owners; then set -- "$@" --config="e2e/$cfg" --workers=1 --retries=0 --reporter=list; fi
docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan "$@"
if test "$mode" != owners; then docker cp "$s/$cfg" "$n":/app/e2e/; fi
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if test "$mode" != owners; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

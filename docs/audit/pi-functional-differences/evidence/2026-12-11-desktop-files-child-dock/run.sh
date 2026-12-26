#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=$2
while ! test -s "$s/$r-build.exit"; do sleep 2; done
test "$(head -1 "$s/$r-build.exit")" = 0
n=aih-child-files-dock-$r-$mode; cfg=child-dock.config.ts
case $mode in
  focused|focused-replay) set -- node_modules/@playwright/test/cli.js test e2e/subagent-lifecycle-live.spec.ts -g 'native child history above';;
  children) set -- node_modules/@playwright/test/cli.js test e2e/subagent-lifecycle-live.spec.ts -g 'saved child preview shares|child history expands|saved child details return';;
  terminals) cfg=terminal-dock.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/terminal-lifecycle-live.spec.ts;;
  side) cfg=settled.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'native model Stop with Files|native side drafts above the dock';;
  owners) set -- node_modules/vitest/vitest.mjs run subagent-lifecycle-http.test.ts terminal-lifecycle-http.test.ts terminal-runtime.test.ts side-chat-http.test.ts escape-stack.test.ts --maxWorkers=1;;
  visual) cfg=written-files.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'garde les files et la commande lisibles';;
  *) exit 2;;
esac
if test "$mode" != owners; then set -- "$@" --config="e2e/$cfg" --workers=1 --retries=0 --reporter=list; fi
docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan "$@"
if test "$mode" != owners; then docker cp "$s/$cfg" "$n":/app/e2e/; fi
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if test "$mode" != owners; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

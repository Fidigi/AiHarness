#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=$2
n=aih-parallel-details-$r-$mode; cfg=settled.config.ts; network=aih-v013-composer-2057
case $mode in
  focused|focused-replay) set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'parallel worktrees:';;
  neighbors|neighbors-replay) set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'native side tool status|native /side stays|native side reasoning';;
  children|children-replay) cfg=child-dock.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/subagent-lifecycle-live.spec.ts -g 'saved child details return';;
  visual|visual-replay) cfg=written-files.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'interactions d’extension';;
  owners|owners-replay) network=none; set -- node_modules/vitest/vitest.mjs run side-chat.test.ts side-chat-http.test.ts terminal-lifecycle-http.test.ts subagent-lifecycle-http.test.ts --maxWorkers=1;;
  search-http|search-http-replay) network=none; set -- node_modules/vitest/vitest.mjs run packages/server/src/web-server.test.ts --maxWorkers=1 -t 'searches exact entries|creates, lists, and removes a disposable Git worktree';;
  *) exit 2;;
esac
if [[ $network != none ]]; then set -- "$@" --config="e2e/$cfg" --workers=1 --retries=0 --reporter=list; fi
docker create --name "$n" --network "$network" --init --shm-size=1g -e CI=1 "ai-harness:v013-$r" node --no-maglev --no-turbofan "$@"
if [[ $network != none ]]; then docker cp "$s/$cfg" "$n":/app/e2e/; fi
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if [[ $network != none ]]; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

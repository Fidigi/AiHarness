#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=$2
n=aih-parallel-recovery-$r-$mode; cfg=settled.config.ts
case $mode in
  focused|focused-replay) set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'parallel worktrees:';;
  neighbors|neighbors-replay) set -- node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts -g 'draft checkout transfer|removed checkout retains read-only history|native /side stays';;
  terminals|terminals-replay) cfg=terminal-dock.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/terminal-lifecycle-live.spec.ts;;
  visual|visual-replay) cfg=written-files.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'terminal PTY';;
  owners|owners-replay) set -- node_modules/vitest/vitest.mjs run workspace-manager.test.ts side-chat-http.test.ts terminal-lifecycle-http.test.ts --maxWorkers=1;;
  worktree-http|worktree-http-replay) set -- node_modules/vitest/vitest.mjs run packages/server/src/web-server.test.ts --maxWorkers=1 -t 'creates, lists, and removes a disposable Git worktree';;
  *) exit 2;;
esac
network=aih-v013-composer-2057
if [[ $mode == owners* || $mode == worktree-http* ]]; then network=none; else set -- "$@" --config="e2e/$cfg" --workers=1 --retries=0 --reporter=list; fi
docker create --name "$n" --network "$network" --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan "$@"
if [[ $network != none ]]; then docker cp "$s/$cfg" "$n":/app/e2e/; fi
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
if [[ $network != none ]]; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi

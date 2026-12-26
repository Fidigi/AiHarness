#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=$2
n=aih-component-http-$r-$mode
set -- node_modules/vitest/vitest.mjs run terminal-component-host.test.ts terminal-component-ownership.test.ts extension-execution-http.test.ts --maxWorkers=1
case $mode in
  focused) set -- "$@" -t component;;
  whole) :;;
  *) exit 2;;
esac
docker create --name "$n" --network none --init --shm-size=1g -e CI=1 "ai-harness:v013-$r" node --no-maglev --no-turbofan "$@"
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"

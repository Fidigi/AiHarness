#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1
while ! test -s "$s/$r-build.exit"; do sleep 2; done
test "$(head -1 "$s/$r-build.exit")" = 0
for mode in focused neighbors owners visual; do
  n=aih-child-parent-$r-$mode; cfg=child-dock.config.ts
  case $mode in
    focused) set -- node_modules/@playwright/test/cli.js test e2e/subagent-lifecycle-live.spec.ts -g 'saved child details return';;
    neighbors) set -- node_modules/@playwright/test/cli.js test e2e/subagent-lifecycle-live.spec.ts -g 'saved child preview shares|child history expands|native child history above';;
    owners) set -- node_modules/vitest/vitest.mjs run subagent-lifecycle-http.test.ts sidebar-state.test.ts side-chat-http.test.ts --maxWorkers=1;;
    visual) cfg=written-files.config.ts; set -- node_modules/@playwright/test/cli.js test e2e/visual.spec.ts -g 'garde les files et la commande lisibles';;
  esac
  if test "$mode" != owners; then set -- "$@" --config="e2e/$cfg" --workers=1 --retries=0 --reporter=list; fi
  docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 ai-harness:v013-$r node --no-maglev --no-turbofan "$@"
  if test "$mode" != owners; then docker cp "$s/$cfg" "$n":/app/e2e/; fi
  (docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :; docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
    if test "$mode" != owners; then docker cp "$n":/app/test-results "$s/$r-$mode"; fi) </dev/null >/dev/null 2>&1 &
done
wait
for id in 8ab06105 "$r"; do
  docker run --rm --network none ai-harness:v013-$id sh -c 'cd /app/packages/web/dist && find . -type f -print0 | sort -z | xargs -0 sha256sum' > "$s/$id-web.sha256"
done
cmp "$s/8ab06105-web.sha256" "$s/$r-web.sha256"
wc -l "$s/$r-web.sha256"

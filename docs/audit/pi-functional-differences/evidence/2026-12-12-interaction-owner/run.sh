#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd)
r=${2:-535a6c1c}
case ${1:-} in
  canonical)
    cd "$s/archive-$r"
    exec make test-e2e IMAGE_TEST=ai-harness:v013-$r-audit CONTAINER_PREFIX=aih-audit-$r \
      PLANTUML_OFFLINE=1 E2E_ARGS='--suite=interactions' \
      E2E_DOCKER_ARGS='--network aih-v013-composer-2057 --init --shm-size=1g';;
  installed-tool)
    n=aih-audit-$r-installed-tool
    image=ai-harness:v013-${r}; if [[ $r != 535a6c1c ]]; then image=ai-harness:v013-types-$r; fi
    docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 "$image" \
      node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test e2e/conversation-live.spec.ts \
      --config=e2e/settled.config.ts --workers=1 --retries=0 --reporter=list -g 'retires the unanswered package request'
    docker cp "$s/settled.config.ts" "$n":/app/e2e/
    docker start -a "$n" > "$s/$r-installed-tool.log" 2>&1 || :
    docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-installed-tool.exit"
    docker cp "$n":/app/test-results "$s/$r-installed-tool";;
  *) exit 2;;
esac

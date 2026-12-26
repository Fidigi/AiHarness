#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd); r=$1; mode=$2
case $mode in
  canonical)
    cd "$s/archive-$r"
    exec make test-e2e IMAGE_TEST=ai-harness:v013-$r-progress-audit CONTAINER_PREFIX=aih-progress-$r \
      PLANTUML_OFFLINE=1 E2E_ARGS='--suite=progress' \
      E2E_DOCKER_ARGS='--network aih-v013-composer-2057 --init --shm-size=1g';;
  proposal)
    n=aih-progress-proposal-$r-unanchored; image=$3
    docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 "$image" \
      node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test e2e/tool-progress.spec.ts \
      --config=e2e/tool-progress.config.ts --workers=1 --retries=0 --reporter=list --update-snapshots=changed \
      -g 'mobile-(light|dark): (genuine live phase|French leaf copy)'
    docker start -a "$n" > "$s/$r-proposal.log" 2>&1 || :
    docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-proposal.exit"
    docker cp "$n":/app/e2e/tool-progress.spec.ts-snapshots "$s/$r-proposal-snapshots";;
  *) exit 2;;
esac

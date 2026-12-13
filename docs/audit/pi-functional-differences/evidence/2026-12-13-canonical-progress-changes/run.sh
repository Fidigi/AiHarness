#!/usr/bin/env bash
set -u
lot=$(cd -- "$(dirname -- "$0")" && pwd)
cd "$lot/archive"
make test-e2e IMAGE_TEST=ai-harness:v013-progress-6b5f773c CONTAINER_PREFIX=aih-progress-6b5f773c PLANTUML_OFFLINE=1 E2E_ARGS='--suite=progress' E2E_DOCKER_ARGS='--network aih-v013-composer-2057 --init --shm-size=1g' > "$lot/progress.log" 2>&1
status=$?
printf '%s\n' "$status" > "$lot/progress.exit"
exit "$status"

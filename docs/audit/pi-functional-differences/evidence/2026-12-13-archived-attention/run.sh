#!/usr/bin/env bash
set -u
lot=$(cd -- "$(dirname -- "$0")" && pwd)
cd "$lot/archive"
make typecheck IMAGE_TYPECHECK=ai-harness:v013-cb56676f PLANTUML_OFFLINE=1 > "$lot/typecheck.log" 2>&1
printf '%s\n' "$?" > "$lot/typecheck.exit"
make build-test IMAGE_TEST=ai-harness:v013-cb56676f PLANTUML_OFFLINE=1 > "$lot/build.log" 2>&1
printf '%s\n' "$?" > "$lot/build.exit"

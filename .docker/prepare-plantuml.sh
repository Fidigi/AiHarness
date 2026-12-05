#!/usr/bin/env bash
# One canonical acquisition on cache miss; consumers may explicitly forbid it.
set -eu
cd "$(dirname "$0")/.."
root=$PWD
jar=build-inputs/plantuml.jar
verify() {
  if [ ! -f "$1" ] || [ -L "$1" ] || [ ! -s "$1" ] || [ "$(wc -c < "$1")" -gt 67108864 ]; then
    printf '%s\n' 'Unsafe pinned PlantUML input.' >&2
    return 1
  fi
  (cd "$(dirname "$1")" && sha256sum --check "$root/.docker/plantuml.sha256")
}
if [ -e "$jar" ] || [ -L "$jar" ]; then
  verify "$jar"
  exit
fi
if [ "${PLANTUML_OFFLINE:-0}" = 1 ]; then
  printf '%s\n' 'Pinned PlantUML input missing; offline consumer refuses acquisition.' >&2
  exit 1
fi
temporary=$(mktemp -d)
container="aiharness-plantuml-$$"
created=0
cleanup() {
  status=$?
  trap - EXIT
  if [ "$created" = 1 ]; then docker rm -f "$container" >/dev/null 2>&1 || { if [ "$status" = 0 ]; then status=1; fi; }; fi
  rm -rf "$temporary"
  printf 'PlantUML acquisition exit=%s\n' "$status" >&2
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
docker create --name "$container" node:24.15.0-bookworm-slim node /tmp/install-plantuml.mjs >/dev/null
created=1
docker cp .docker/install-plantuml.mjs "$container:/tmp/install-plantuml.mjs"
docker cp .docker/plantuml.sha256 "$container:/tmp/plantuml.sha256"
docker start --attach "$container"
docker cp "$container:/usr/local/share/ai-harness/plantuml.jar" "$temporary/plantuml.jar"
verify "$temporary/plantuml.jar"
mkdir -p build-inputs
mv "$temporary/plantuml.jar" "$jar"

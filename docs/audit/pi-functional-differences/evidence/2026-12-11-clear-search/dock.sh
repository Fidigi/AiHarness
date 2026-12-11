#!/usr/bin/env bash
set -eu
s=$(cd "$(dirname "$0")" && pwd)
r=$1; mode=$2
n=aih-dock-search-$r-$mode
args=()
if test "$mode" = red; then args=(-g '844|932'); fi
docker create --name "$n" --network aih-v013-composer-2057 --init --shm-size=1g -e CI=1 "ai-harness:v013-$r" node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test -c e2e/landscape-dock.config.ts --workers=1 --retries=0 --reporter=list "${args[@]}"
for f in "$s/"landscape-dock.{config,spec}.ts; do docker cp "$f" "$n":/app/e2e/; done
docker start -a "$n" > "$s/$r-$mode.log" 2>&1 || :
docker inspect -f '{{.State.ExitCode}}' "$n" > "$s/$r-$mode.exit"
mkdir -p "$s/$r-$mode"
for name in file-dock-fr-844-light file-dock-en-932-dark file-dock-fr-959-dark file-dock-en-959-light; do
  case $mode:$name in red:*959*) continue;; esac
  docker cp "$n":/tmp/"$name.png" "$s/$r-$mode/"
done

#!/usr/bin/env bash
set -euo pipefail
image=$1
container=$2
input=$3
output=$4
source "$(dirname "$0")/coverage-tree.sh"
[[ ${COVERAGE_CONTEXT:-} =~ ^[a-f0-9]{40}:[0-9]+:[0-9]+$ ]] || exit 2
validate_coverage "$input" || exit 1
mkdir -p "$(dirname "$output")"
mkdir "$output"
created=0
cleanup() {
  status=$?
  trap - EXIT
  set +e
  coverage=unavailable
  export_failed=false
  if [ "$created" = 1 ]; then
    if ! docker inspect --format '{"imageId":{{json .Image}},"exitCode":{{json .State.ExitCode}},"oomKilled":{{json .State.OOMKilled}},"startedAt":{{json .State.StartedAt}},"finishedAt":{{json .State.FinishedAt}}}' "$container" > "$output/container.json"; then
      rm -f "$output/container.json"; export_failed=true
    fi
    copied=false
    if docker cp "$container:/app/test-results/unit/coverage" "$output/coverage" 2>/dev/null; then copied=true; fi
    if [ -e "$output/coverage" ] || [ -L "$output/coverage" ]; then
      coverage=incomplete
      if validate_coverage "$output/coverage"; then
        if "$copied"; then
          coverage=copied
          for file in coverage-final.json coverage-summary.json index.html lcov.info summary.md merge.json; do
            [ -s "$output/coverage/$file" ] || coverage=incomplete
          done
        fi
      else
        coverage=rejected
        rm -rf "$output/coverage"
      fi
    fi
    docker rm -f "$container" >/dev/null 2>&1 || export_failed=true
  fi
  [ "$coverage" = copied ] || export_failed=true
  printf '{"kind":"coverage-merge-replay","runnerExitCode":%s,"coverage":"%s","exportFailed":%s}\n' "$status" "$coverage" "$export_failed" > "$output/export.json" || export_failed=true
  if [ "$status" = 0 ] && [ "$export_failed" = true ]; then status=1; fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
docker create --name "$container" -e CI=true -e "COVERAGE_CONTEXT=$COVERAGE_CONTEXT" "$image" \
  node .docker/coverage-ci.mjs merge /app/coverage-input /app/test-results/unit/coverage >/dev/null
created=1
docker cp "$input" "$container:/app/coverage-input"
docker start --attach "$container"

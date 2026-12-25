#!/usr/bin/env bash
set -euo pipefail
image=$1
container=$2
input=$3
output=$4
source "$(dirname "$0")/coverage-tree.sh"
[[ ${COVERAGE_CONTEXT:-} =~ ^[a-f0-9]{40}:[0-9]+:[0-9]+$ ]] || exit 2
docker_env=(-e CI=true -e "COVERAGE_CONTEXT=$COVERAGE_CONTEXT")
if [[ -n ${CI_UNIT_PARTITIONS:-} ]]; then
  count=$(coverage_partition_count) || exit 2
  [[ -z ${CI_WEIGHTED_UNITS:-} ]] || exit 2
  docker_env+=(-e "CI_UNIT_PARTITIONS=$count")
fi
if [[ -n ${CI_WEIGHTED_UNITS:-} ]]; then
  [[ $CI_WEIGHTED_UNITS == 1 ]] || exit 2
  docker_env+=(-e CI_WEIGHTED_UNITS=1)
fi
timings=()
timing_failed=false
timing_enabled=false
if [[ ${PERF_TIMING:-} == 1 || ${CI_PHASE_TIMING:-} == 1 ]]; then timing_enabled=true; fi
timing() {
  if "$timing_enabled"; then
    local elapsed rest
    # Same monotonic, centisecond-resolution clock as the unit collector.
    if read -r elapsed rest < /proc/uptime && [[ $elapsed =~ ^[0-9]+\.[0-9]{2}$ ]]; then
      timings+=("{\"phase\":\"$1\",\"event\":\"$2\",\"uptimeSeconds\":$elapsed}")
    else timing_failed=true; fi
  fi
}
# Keep full downloaded artifacts untouched. A wider comparison transports only
# the merge inputs, losslessly compressing the large native JSON report.
stage_width_inputs() {
  local raw=$1 target=$2 attempt=${COVERAGE_CONTEXT##*:} folder source dest file i
  local -a leaf
  [ -d "$raw" ] && [ ! -L "$raw" ] || return 1
  [ "$(find "$raw" -mindepth 1 -maxdepth 1 -printf '.' | wc -c)" = "$count" ] || return 1
  for ((i=1; i<=count; i++)); do
    folder="unit-results-partition-$i-attempt-$attempt"
    validate_coverage "$raw/$folder" || return 1
    [ "$(find "$raw/$folder" -mindepth 1 -maxdepth 1 -printf '.' | wc -c)" = 1 ] || return 1
    leaf=("$raw/$folder/"*)
    source=${leaf[0]}
    [[ -d $source && ${source##*/} =~ ^[0-9]+$ ]] || return 1
    dest="$target/$folder/${source##*/}"
    mkdir -p "$dest/coverage" || return 1
    for file in export.json container.json outcomes.json coverage/shard.json coverage/blob.json; do
      [ -f "$source/$file" ] && cp -- "$source/$file" "$dest/$file" || return 1
    done
    [ -f "$source/vitest.json" ] && gzip -n -1 -c -- "$source/vitest.json" > "$dest/vitest.json.gz" || return 1
  done
}

staged=''
timing input-validation start
if [[ -n ${CI_UNIT_PARTITIONS:-} ]]; then
  staged=$(mktemp -d)
  trap 'rm -rf -- "$staged"' EXIT
  stage_width_inputs "$input" "$staged" || exit 1
  input=$staged
fi
validate_coverage "$input" || exit 1
timing input-validation end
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
    timing inspect start
    if ! docker inspect --format '{"imageId":{{json .Image}},"exitCode":{{json .State.ExitCode}},"oomKilled":{{json .State.OOMKilled}},"startedAt":{{json .State.StartedAt}},"finishedAt":{{json .State.FinishedAt}}}' "$container" > "$output/container.json"; then
      rm -f "$output/container.json"; export_failed=true
    fi
    timing inspect end
    copied=false
    timing report-copy start
    if docker cp "$container:/app/test-results/unit/coverage" "$output/coverage" 2>/dev/null; then copied=true; fi
    timing report-copy end
    if [ -e "$output/coverage" ] || [ -L "$output/coverage" ]; then
      timing report-validation start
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
      timing report-validation end
    fi
    timing retirement start
    docker rm -f "$container" >/dev/null 2>&1 || export_failed=true
    timing retirement end
  fi
  if "$timing_enabled"; then
    printf '%s\n' "${timings[@]}" > "$output/transport.jsonl" || timing_failed=true
  fi
  if [[ -n $staged ]]; then rm -rf -- "$staged" || export_failed=true; fi
  [ "$timing_failed" = false ] || export_failed=true
  [ "$coverage" = copied ] || export_failed=true
  printf '{"kind":"coverage-merge-replay","runnerExitCode":%s,"coverage":"%s","exportFailed":%s}\n' "$status" "$coverage" "$export_failed" > "$output/export.json" || export_failed=true
  if [ "$status" = 0 ] && [ "$export_failed" = true ]; then status=1; fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
timing create start
docker create --name "$container" "${docker_env[@]}" "$image" \
  node .docker/coverage-ci.mjs merge /app/coverage-input /app/test-results/unit/coverage >/dev/null
created=1
timing create end
timing input-copy start
docker cp "$input" "$container:/app/coverage-input"
timing input-copy end
timing runner start
runner_status=0
docker start --attach "$container" || runner_status=$?
timing runner end
exit "$runner_status"

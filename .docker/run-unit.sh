#!/usr/bin/env bash
# Keep each stopped container until its available unit evidence has been exported.
set -euo pipefail
image=$1
container=$2
output=$3
shift 3
coverage_requested=false
coverage_args=()
for argument in "$@"; do
  if [ "$argument" = --coverage ]; then
    coverage_requested=true
    coverage_args=(--coverage.reportsDirectory=/app/test-results/unit/coverage)
  fi
done
source "$(dirname "$0")/coverage-tree.sh"
partial=false
docker_env=(-e CI=true -e "COVERAGE_CONTEXT=${COVERAGE_CONTEXT:-}")
partial_args=()
count=$(coverage_partition_count) || exit 2
if [[ " $* " == *' --config=vitest.coverage-ci.config.ts '* ]]; then
  [[ $# = 3 && " $* " == *' --coverage '* && ${COVERAGE_CONTEXT:-} =~ ^[a-f0-9]{40}:[0-9]+:[0-9]+$ ]] || exit 2
  [[ " $* " =~ ' --shard='([1-8])"/$count " ]] && (( BASH_REMATCH[1] <= count )) || exit 2
  partial=true
  partial_args=(--reporter=/app/.docker/coverage-shard.mjs)
fi
if [[ -n ${CI_UNIT_PARTITIONS:-} ]]; then
  [[ $partial == true && -z ${CI_WEIGHTED_UNITS:-} ]] || exit 2
  docker_env+=(-e "CI_UNIT_PARTITIONS=$count")
fi
if [[ -n ${CI_WEIGHTED_UNITS:-} ]]; then
  [[ $CI_WEIGHTED_UNITS == 1 && $partial == true ]] || exit 2
  docker_env+=(-e CI_WEIGHTED_UNITS=1)
fi
command -v node >/dev/null # Metadata accounting only; no host test execution.
mkdir -p "$(dirname "$output")"
mkdir "$output" # Refuse stale evidence rather than overwriting another invocation.
created=0
timing_failed=false
timing_enabled=false
if [[ ${PERF_TIMING:-} == 1 || ${CI_PHASE_TIMING:-} == 1 ]]; then timing_enabled=true; fi
timing() {
  if "$timing_enabled"; then
    # Linux monotonic uptime,centisecond resolution;never argv/env/error payloads.
    if read -r elapsed rest < /proc/uptime && printf '{"phase":"%s","event":"%s","uptimeSeconds":%s}\n' "$1" "$2" "$elapsed" >> "$output/transport.jsonl"; then :
    else timing_failed=true; fi
  fi
}
cleanup() {
  status=$?
  trap - EXIT
  set +e
  timing runner end
  report=unavailable
  outcomes=unavailable
  progress=unavailable
  accounting=unavailable
  accounting_failed=true
  coverage=unavailable
  coverage_metadata=
  export_failed=false
  if [ "$created" = 1 ]; then
    timing inspect start
    docker inspect --format '{"imageId":{{json .Image}},"status":{{json .State.Status}},"exitCode":{{json .State.ExitCode}},"oomKilled":{{json .State.OOMKilled}},"startedAt":{{json .State.StartedAt}},"finishedAt":{{json .State.FinishedAt}}}' "$container" > "$output/container.json"
    if [ "$?" -ne 0 ]; then rm -f "$output/container.json"; export_failed=true; fi
    if "$timing_enabled"; then
      docker inspect --format '{"imageId":{{json .Image}},"cpuNano":{{json .HostConfig.NanoCpus}},"cpuPeriod":{{json .HostConfig.CpuPeriod}},"cpuQuota":{{json .HostConfig.CpuQuota}},"cpuset":{{json .HostConfig.CpusetCpus}},"memoryBytes":{{json .HostConfig.Memory}},"pidsLimit":{{json .HostConfig.PidsLimit}},"shmBytes":{{json .HostConfig.ShmSize}},"networkMode":{{json .HostConfig.NetworkMode}},"init":{{json .HostConfig.Init}}}' "$container" > "$output/runtime-container.json" || timing_failed=true
    fi
    timing inspect end
    timing report-transport start
    for file in vitest outcomes progress; do
      disposition=unavailable
      extension=json; [ "$file" != progress ] || extension=jsonl
      target="$output/$file.$extension"
      if docker cp "$container:/app/test-results/unit/$file.$extension" "$target" 2>/dev/null; then
        if [ -f "$target" ] && [ ! -L "$target" ] && [ -s "$target" ] && [ "$(wc -c < "$target")" -le 67108864 ]; then
          disposition=copied
        else
          disposition=rejected
        fi
      fi
      if [ "$disposition" != copied ]; then rm -rf "$target"; export_failed=true; fi
      case "$file" in vitest) report=$disposition;; outcomes) outcomes=$disposition;; progress) progress=$disposition;; esac
    done
    timing report-transport end
    if "$coverage_requested"; then
      coverage_copied=false
      if docker cp "$container:/app/test-results/unit/coverage" "$output/coverage" 2>/dev/null; then coverage_copied=true; fi
      if [ -e "$output/coverage" ] || [ -L "$output/coverage" ]; then
        if validate_coverage "$output/coverage"; then
          coverage=incomplete
          if "$coverage_copied"; then
            if "$partial"; then
              if [ -s "$output/coverage/blob.json" ] && [ -s "$output/coverage/shard.json" ]; then coverage=partial; fi
            elif [ -s "$output/coverage/coverage-final.json" ] && [ -s "$output/coverage/index.html" ]; then coverage=copied; fi
          fi
        else
          coverage=rejected
          rm -rf "$output/coverage"
        fi
      fi
    fi
  fi
  timing accounting start
  node "$(dirname "$0")/test-accounting.mjs" "$output" "$status"
  [ "$?" -ne 0 ] || accounting_failed=false
  [ ! -s "$output/accounting.json" ] || accounting=copied
  timing accounting end
  timing retirement start
  if [ "$created" = 1 ]; then docker rm -f "$container" >/dev/null 2>&1 || export_failed=true; fi
  timing retirement end
  [ "$timing_failed" = false ] || export_failed=true
  if [ "$report" != copied ] || [ "$outcomes" != copied ] || [ "$progress" != copied ] || [ "$accounting" != copied ]; then
    export_failed=true
    printf '%s\n' 'UNIT_REPORT_UNAVAILABLE: retain the runner/container disposition; do not infer passing or executed cases.' >&2
  fi
  if "$coverage_requested"; then
    coverage_metadata=",\"coverage\":\"$coverage\""
    if [ "$coverage" != copied ] && { ! "$partial" || [ "$coverage" != partial ]; }; then
      export_failed=true
      printf '%s\n' 'COVERAGE_REPORT_UNAVAILABLE: retain native failure/partial evidence, never infer a complete coverage result.' >&2
    fi
  fi
  final_status=$status
  if [ "$status" -eq 0 ] && { [ "$export_failed" = true ] || [ "$accounting_failed" = true ]; }; then final_status=1; fi
  printf '{"runnerExitCode":%s,"finalExitCode":%s,"report":"%s","outcomes":"%s","progress":"%s","accounting":"%s","accountingFailed":%s,"exportFailed":%s%s}\n' "$status" "$final_status" "$report" "$outcomes" "$progress" "$accounting" "$accounting_failed" "$export_failed" "$coverage_metadata" > "$output/export.json" || { [ "$final_status" -ne 0 ] || final_status=1; }
  exit "$final_status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
labels=()
if [[ ${PERF_TIMING:-} == 1 ]]; then
  labels=(--label "ai-harness.timing=$container")
  docker_env+=(-e PERF_TIMING=1)
fi
timing create start
docker create --init --name "$container" "${labels[@]}" "${docker_env[@]}" "$image" \
  npm test -- "$@" --reporter=default --reporter=json --reporter=/app/.docker/unit-outcomes.mjs --outputFile.json=/app/test-results/unit/vitest.json "${coverage_args[@]}" "${partial_args[@]}" >/dev/null
created=1
timing create end
timing runner start
docker start --attach "$container"

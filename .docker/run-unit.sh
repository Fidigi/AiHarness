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
if [[ " $* " == *' --config=vitest.coverage-ci.config.ts '* ]]; then
  [[ $# = 3 && " $* " == *' --coverage '* && " $* " =~ ' --shard='[1-4]'/4 ' && ${COVERAGE_CONTEXT:-} =~ ^[a-f0-9]{40}:[0-9]+:[0-9]+$ ]] || exit 2
  partial=true
  partial_args=(--reporter=/app/.docker/coverage-shard.mjs)
fi
command -v node >/dev/null # Metadata accounting only; no host test execution.
mkdir -p "$(dirname "$output")"
mkdir "$output" # Refuse stale evidence rather than overwriting another invocation.
created=0
cleanup() {
  status=$?
  trap - EXIT
  set +e
  report=unavailable
  outcomes=unavailable
  progress=unavailable
  accounting=unavailable
  accounting_failed=true
  coverage=unavailable
  coverage_metadata=
  export_failed=false
  if [ "$created" = 1 ]; then
    docker inspect --format '{"imageId":{{json .Image}},"status":{{json .State.Status}},"exitCode":{{json .State.ExitCode}},"oomKilled":{{json .State.OOMKilled}},"startedAt":{{json .State.StartedAt}},"finishedAt":{{json .State.FinishedAt}}}' "$container" > "$output/container.json"
    if [ "$?" -ne 0 ]; then rm -f "$output/container.json"; export_failed=true; fi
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
  node "$(dirname "$0")/test-accounting.mjs" "$output" "$status"
  [ "$?" -ne 0 ] || accounting_failed=false
  [ ! -s "$output/accounting.json" ] || accounting=copied
  if [ "$created" = 1 ]; then docker rm -f "$container" >/dev/null 2>&1 || export_failed=true; fi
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
docker create --init --name "$container" "${docker_env[@]}" "$image" \
  npm test -- "$@" --reporter=default --reporter=json --reporter=/app/.docker/unit-outcomes.mjs --outputFile.json=/app/test-results/unit/vitest.json "${coverage_args[@]}" "${partial_args[@]}" >/dev/null
created=1
docker start --attach "$container"

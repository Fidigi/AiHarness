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
validate_coverage() {
  local directory=$1 bad entries
  [ -d "$directory" ] && [ ! -L "$directory" ] || return 1
  bad=$(find "$directory" -mindepth 1 \( \( ! -type f ! -type d \) -o \( -type f -links +1 \) \) -print -quit 2>/dev/null) || return 1
  [ -z "$bad" ] || return 1
  bad=$(find "$directory" -mindepth 25 -print -quit 2>/dev/null) || return 1
  [ -z "$bad" ] || return 1
  entries=$(find "$directory" -mindepth 1 -printf '.' 2>/dev/null | wc -c) || return 1
  [ "$entries" -le 10000 ] || return 1
  find "$directory" -type f -printf '%s\n' 2>/dev/null | awk '{ if ($1 > 67108864) invalid=1; total+=$1 } END { exit (invalid || total > 268435456) }'
}
mkdir -p "$(dirname "$output")"
mkdir "$output" # Refuse stale evidence rather than overwriting another invocation.
created=0
cleanup() {
  status=$?
  trap - EXIT
  set +e
  report=unavailable
  outcomes=unavailable
  coverage=unavailable
  coverage_metadata=
  export_failed=false
  if [ "$created" = 1 ]; then
    docker inspect --format '{"imageId":{{json .Image}},"status":{{json .State.Status}},"exitCode":{{json .State.ExitCode}},"oomKilled":{{json .State.OOMKilled}},"startedAt":{{json .State.StartedAt}},"finishedAt":{{json .State.FinishedAt}}}' "$container" > "$output/container.json"
    if [ "$?" -ne 0 ]; then rm -f "$output/container.json"; export_failed=true; fi
    for file in vitest outcomes; do
      disposition=unavailable
      if docker cp "$container:/app/test-results/unit/$file.json" "$output/$file.json" 2>/dev/null; then
        if [ -f "$output/$file.json" ] && [ ! -L "$output/$file.json" ] && [ -s "$output/$file.json" ] && [ "$(wc -c < "$output/$file.json")" -le 67108864 ]; then
          disposition=copied
        else
          disposition=rejected
        fi
      fi
      if [ "$disposition" != copied ]; then rm -rf "$output/$file.json"; export_failed=true; fi
      if [ "$file" = vitest ]; then report=$disposition; else outcomes=$disposition; fi
    done
    if "$coverage_requested"; then
      coverage_copied=false
      if docker cp "$container:/app/test-results/unit/coverage" "$output/coverage" 2>/dev/null; then coverage_copied=true; fi
      if [ -e "$output/coverage" ] || [ -L "$output/coverage" ]; then
        if validate_coverage "$output/coverage"; then
          coverage=incomplete
          if "$coverage_copied" && [ -s "$output/coverage/coverage-final.json" ] && [ -s "$output/coverage/index.html" ]; then coverage=copied; fi
        else
          coverage=rejected
          rm -rf "$output/coverage"
        fi
      fi
    fi
    docker rm -f "$container" >/dev/null 2>&1 || export_failed=true
  fi
  if [ "$report" != copied ] || [ "$outcomes" != copied ]; then
    export_failed=true
    printf '%s\n' 'UNIT_REPORT_UNAVAILABLE: retain the runner/container disposition; do not infer passing or executed cases.' >&2
  fi
  if "$coverage_requested"; then
    coverage_metadata=",\"coverage\":\"$coverage\""
    if [ "$coverage" != copied ]; then
      export_failed=true
      printf '%s\n' 'COVERAGE_REPORT_UNAVAILABLE: retain native failure/partial evidence, never infer a complete coverage result.' >&2
    fi
  fi
  printf '{"runnerExitCode":%s,"report":"%s","outcomes":"%s","exportFailed":%s%s}\n' "$status" "$report" "$outcomes" "$export_failed" "$coverage_metadata" > "$output/export.json" || export_failed=true
  if [ "$status" -eq 0 ] && [ "$export_failed" = true ]; then status=1; fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
docker create --name "$container" -e CI=true "$image" \
  npm test -- "$@" --reporter=default --reporter=json --reporter=/app/.docker/unit-outcomes.mjs --outputFile.json=/app/test-results/unit/vitest.json "${coverage_args[@]}" >/dev/null
created=1
docker start --attach "$container"

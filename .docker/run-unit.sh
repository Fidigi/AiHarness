#!/usr/bin/env bash
# Keep each stopped container until its available unit evidence has been exported.
set -eu
image=$1
container=$2
output=$3
shift 3
mkdir -p "$(dirname "$output")"
mkdir "$output" # Refuse stale evidence rather than overwriting another invocation.
created=0
cleanup() {
  status=$?
  trap - EXIT
  set +e
  report=unavailable
  export_failed=false
  if [ "$created" = 1 ]; then
    docker inspect --format '{"imageId":{{json .Image}},"status":{{json .State.Status}},"exitCode":{{json .State.ExitCode}},"oomKilled":{{json .State.OOMKilled}},"startedAt":{{json .State.StartedAt}},"finishedAt":{{json .State.FinishedAt}}}' "$container" > "$output/container.json"
    if [ "$?" -ne 0 ]; then rm -f "$output/container.json"; export_failed=true; fi
    if docker cp "$container:/app/test-results/unit/vitest.json" "$output/vitest.json" 2>/dev/null; then
      if [ -f "$output/vitest.json" ] && [ ! -L "$output/vitest.json" ] && [ -s "$output/vitest.json" ] && [ "$(wc -c < "$output/vitest.json")" -le 67108864 ]; then
        report=copied
      else
        report=rejected
      fi
    fi
    docker rm -f "$container" >/dev/null 2>&1 || export_failed=true
  fi
  if [ "$report" != copied ]; then
    rm -rf "$output/vitest.json"
    export_failed=true
    printf '%s\n' 'UNIT_REPORT_UNAVAILABLE: retain the runner/container disposition; do not infer passing or executed cases.' >&2
  fi
  printf '{"runnerExitCode":%s,"report":"%s","exportFailed":%s}\n' "$status" "$report" "$export_failed" > "$output/export.json" || export_failed=true
  if [ "$status" -eq 0 ] && [ "$export_failed" = true ]; then status=1; fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
docker create --name "$container" -e CI=true "$image" \
  npm test -- "$@" --reporter=default --reporter=json --outputFile.json=/app/test-results/unit/vitest.json >/dev/null
created=1
docker start --attach "$container"

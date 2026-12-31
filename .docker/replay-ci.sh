#!/usr/bin/env bash
# Diagnostic replay of one ordinary CI job on a locally available immutable image.
set -euo pipefail
lane=${REPLAY_LANE:-}
shard=${REPLAY_SHARD:-}
image=${REPLAY_IMAGE:-}
case "$lane:$shard" in
  unit:[1-4]/4|e2e:[1-4]/4|e2e:[1-6]/6) ;;
  *) printf 'Expected REPLAY_LANE=unit|e2e and a valid REPLAY_SHARD=N/4 or browser N/6.\n' >&2; exit 2 ;;
esac
if [[ ! $image =~ ^sha256:[a-f0-9]{64}$ ]] || [[ $(docker image inspect --format '{{.Id}}' "$image") != "$image" ]]; then
  printf 'REPLAY_IMAGE must be a locally available sha256 Docker image ID, not a tag.\n' >&2
  exit 2
fi
revision=${REPLAY_REVISION:-$(git rev-parse --verify HEAD)}
[[ $revision =~ ^[a-f0-9]{40}$ ]] || { printf 'Expected a full REPLAY_REVISION SHA.\n' >&2; exit 2; }
output=$(mktemp -d "${TMPDIR:-/tmp}/aih-ci-replay.XXXXXXXX")
container=${output##*/}
# Run zero is a local diagnostic, never a producer for the hosted coverage merge.
export COVERAGE_CONTEXT="$revision:0:$(date +%s)" CI_PHASE_TIMING=1
# The unit collector's monotonic clock is available on Linux hosts.
if [[ $lane == unit && ! -r /proc/uptime ]]; then CI_PHASE_TIMING=0; fi
unset CI_UNIT_PARTITIONS CI_WEIGHTED_UNITS
printf 'Replay %s %s\nImage: %s\nResults: %s\n' "$lane" "$shard" "$image" "$output"
printf '%s\n' "$image $lane $shard $COVERAGE_CONTEXT" > "$output/replay.txt"
docker info --format '{"docker":{{json .ServerVersion}},"kernel":{{json .KernelVersion}},"os":{{json .OperatingSystem}},"arch":{{json .Architecture}},"cpus":{{json .NCPU}},"memoryBytes":{{json .MemTotal}}}' > "$output/host.json"
if [[ $lane == unit ]]; then
  exec bash .docker/run-unit.sh "$image" "$container" "$output/unit" \
    "--shard=$shard" --coverage --config=vitest.coverage-ci.config.ts
fi
node .docker/e2e-artifacts.mjs --check-tools
owned=''
cleanup() {
  local status=$?
  trap - EXIT
  set +e
  node .docker/e2e-artifacts.mjs "$owned" "$status" "$output"
  exit $?
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
timing=()
[[ ${PERF_TIMING:-} != 1 ]] || timing=(-e PERF_TIMING=1)
docker create --pull=never --name "$container" --shm-size=1g -e CI=true \
  -e "COVERAGE_CONTEXT=$COVERAGE_CONTEXT" "${timing[@]}" "$image" \
  node .docker/run-e2e.mjs "--ci-partition=$shard" >/dev/null
owned=$container
docker start --attach "$container"

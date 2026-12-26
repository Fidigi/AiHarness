#!/usr/bin/env bash
set -eu
n=$(cd "$(dirname "$0")" && pwd)
source_tree=$1
name=$2
out=$n/$name
mkdir "$out"
cd "$n/work"
sha256sum --quiet -c "$n/inputs.sha256"
# Copy the original already exported trees into a disposable container, excluding host receipts.
# This container is not the original test runner. Reconstruct only source validity for a collector diagnostic.
c=$(docker create --init --network none ai-harness:qa01-history-spacing node --input-type=module -e "import { recordSource } from './.docker/e2e-artifacts.mjs';import { mkdir } from 'node:fs/promises';await mkdir('.e2e-updated-baselines'); if(!await recordSource('/app',1)) process.exit(2);process.exit(1)")
echo "$c" > "$out/container.id"
docker cp .docker/e2e-artifacts.mjs "$c":/app/.docker/
(cd "$source_tree" && tar --exclude=test-results/e2e-accounting.json --exclude=test-results/e2e-container.json --exclude=test-results/e2e-export.json -cf - playwright-report test-results) | docker cp - "$c":/app/
docker start -a "$c" || true
status=$(docker inspect -f '{{.State.ExitCode}}' "$c")
[[ $status = 1 ]]
code=0
node .docker/e2e-artifacts.mjs "$c" "$status" "$out" || code=$?
printf 'diagnostic collector exit %s\n' "$code"
[[ $code = 1 ]]
(cd "$source_tree" && sha256sum test-results/e2e-suites.json test-results/*/report.json playwright-report/*/index.html) > "$out/original.sha256"
(cd "$out" && sha256sum -c original.sha256)

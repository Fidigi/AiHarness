# QA-01 — independent Linux verification

**2026-12-24: inputs verified.** [The later PR run](../2026-12-24-qa01-ci/README.md#independent-linux-ci) ran on hosted Linux and did not pass all gates. For the archive commands below, use a separate Linux x64 host, not another container on the same WSL2 kernel. The local [Root result](../2026-12-23-qa01-owner/README.md#root-disposition-on-0387dc55) and [Parity retirement failure](../2026-12-23-qa01-owner/README.md#parity-disposition-on-0387dc55) remain failures. Do not restart an engine that hosts deployed services to run this check.

## Local integrated comparison on `934c84d8`

[All 12 selected emitted-host cases](./receipts/integrated.txt) passed once with one worker, no retries, no skips and snapshot updates disabled. The report and test artifacts were copied; the container exited 0. The selection covers the linked A/B journey, both installed component locales, three side conversations, four reading profiles and two cache journeys. All 330 tracked E2E PNG hashes match the frozen image, including the [43 reviewed paths](../2026-12-23-qa01-owner/receipts/appearance-reviewed-pngs.txt). This was not the full Standard suite.

The [child preview](./captures/parallel-a-child-preview.png) shows A's original terminal and attached draft. Two notices overlap part of the child log, as in the [earlier expiry check](../2026-12-23-qa01-owner/README.md#child-preview-after-notice-expiry). B alone was stopped and its dirty checkout removed with separate consent. [B offers recovery from read-only history](./captures/parallel-b-recovery-ready.png). [A after settlement and reload](./captures/parallel-a-settled-reload.png) retains its attachment, draft and terminal.

### Pi Web comparison

Pi Web `bd89f8cf` is on the left and AiHarness on the right. Rows show history, first draft, Appearance and README source without plugins. All [32 observations](./receipts/metrics.jsonl.gz) were online, with no recorded page or HTTP errors, external attempts or horizontal page overflow. The 16 native measurement records match the [previous comparison](../2026-12-23-qa01-owner/receipts/appearance-metrics.jsonl.gz) byte for byte. This does not imply identical screenshot pixels. The two changed Pi Web measurements are the phone sidebar's x position during the first draft.

| Viewport | Light | Dark |
|---|---|---|
| 1440 × 900 | [Desktop](./captures/desktop-light.png) | [Desktop](./captures/desktop-dark.png) |
| 390 × 844 | [Phone](./captures/mobile-light.png) | [Phone](./captures/mobile-dark.png) |

Both desktop sidebars measure 260px and both reading tables span 818px. The phone tables span 350px upstream and 356px natively. Native keeps the checkout visible for worktree identification, named Back for the phone reader and a keyboard focus ring on the six supported themes. Both installed extensions expose the inline approval action ([Pi Web](./captures/pi-web-tool.png), [native](./captures/native-tool.png)) with `allow-scripts` isolation and three loopback calls. Both retained counter 1 through targeted Stop and advanced to 2. The post-Stop images are identical to the earlier [full-screen Pi Web panel](../2026-12-23-qa01-owner/captures/appearance-pi-web-after-stop.png) and [native panel above the live conversation](../2026-12-23-qa01-owner/captures/appearance-native-after-stop.png). The latter keeps the conversation accessible without dismissing the component.

[Docker event order](./receipts/visual.txt) separates the ten successful browser commands and exports from subsequent fixture shutdown. After the requested SIGTERM, all five native hosts exited 0 and all five Pi Web hosts exited 1. A separate [readiness and stop control](./receipts/stop-only.txt), without a browser, observed HTTP 200, then Next.js exit 0 with no signal and outer fixture exit 1. The fixture maps `code || 1` to its own exit code even on clean child shutdown. This reproduces the outer status, not the unrecorded child statuses of the five earlier hosts. Those exits remain recorded as 1.

Raw local workspace: `/tmp/aih-qa01-terminal.ROd2kO/visual/`. [SHA-256 manifest](./SHA256SUMS). No product or baseline change.

## Earlier French Settings timeout: controlled comparison

The [original 390px failure](../2026-12-23-qa01-owner/README.md#settings-entry-timing) occurred on the second visit to `/settings#providers`. Two [disposable controls](./receipts/entry-controls.sh.txt) used that same `eff59465` image, Vite host, test file, navigation helper and 5,000ms visibility assertion. Only the French locale module in each disposable container received an eight-second delay on visit two: one asynchronous wait, one synchronous main-thread hold. These are deliberately failing controls, **not** retries or evidence of passing behavior on `934c84d8`.

[Trace inspection](./receipts/entry-inspect.py.txt) matched the browser assertion, its own frame snapshots and the runner step. [Times](./receipts/entry-controls.txt) are milliseconds after navigation began. All four French module requests reported HTTP 200.

| Observation | Browser assertion end | After snapshot | Runner step end | Subsequent DOM observation |
|---|---:|---:|---:|---|
| `eff59465` original failure | 5,166.8 | Missing | 32,572.5 | Closed context |
| `47aa870a` separate passing case | 687.6 | 713.6 | 714.8 | Not requested |
| Asynchronous control, exit 1 | 5,177.3 | 5,181.2 | 5,182.7 | Loading boundary, no dialog |
| Synchronous control, exit 1 | 5,183.8 | 8,652.3 | 8,655.2 | Dialog already present, no loading boundary |

Playwright Core 1.63.0 records the action end before awaiting its after-call snapshot (`coreBundle.js` lines 19156–19161 and 25955–25965). A blocked main thread reproduced a reporting delay and a stale observation: the [diagnostic](../../../../../e2e/fixtures/settings-navigation.ts#L162) observed a visible dialog **after** the assertion had failed. Neither control reproduced the original missing after-snapshot or established the cause of the 27.4s reporting gap. Do not infer a locale defect or a renderer signal. No tracked code, deadline or assertion changed. Raw local data: `/tmp/aih-qa01-entry.FQOfL1/`.

## Reconstruct the test inputs

The base is local commit `0387dc554a6f07590a8b45a6f8bf0b1be9550209`. The [patch](./receipts/diagnostics.patch.gz) contains only the two CLI diagnostic fixtures; apply it to the base, not on top of the updated working tree. The [manifest](./receipts/inputs.sha256.gz) covers 2,196 files outside top-level `docs/`, including the staged PlantUML JAR and nested SDK README. No test output or personal configuration is an input.

Run from the repository root in Bash, with that commit available and the pinned JAR already staged. Only the new temporary directory receives the patch.

```bash
set -euo pipefail
r=$PWD/docs/audit/pi-functional-differences/evidence/2026-12-24-qa01-handoff
(cd "$r" && sha256sum -c SHA256SUMS)
job=$(mktemp -d)
mkdir "$job/work" "$job/bin"
git archive --format=tar 0387dc554a6f07590a8b45a6f8bf0b1be9550209 -- . ':(exclude)docs' | tar -xf - -C "$job/work"
mkdir -p "$job/work/build-inputs"
cp build-inputs/plantuml.jar "$job/work/build-inputs/"
gzip -dc "$r/receipts/inputs.sha256.gz" > "$job/inputs.sha256"
cd "$job/work"
gzip -dc "$r/receipts/diagnostics.patch.gz" | git apply --check -
gzip -dc "$r/receipts/diagnostics.patch.gz" | git apply -
sha256sum --quiet -c ../inputs.sha256
test "$(find . -type f | wc -l)" -eq 2196
PLANTUML_OFFLINE=1 make prepare-plantuml
```

[Local reconstruction](./receipts/reconstruction.txt) verified the entire list before and after `make build-test`. Docker reused its cache and returned `934c84d8` with all 1,844 emitted files identical to the focused candidate. This is not a second clean build. Record the actual base digest, runner and desktop image IDs on the other host; do not assume cache or dependency equivalence.

### Alternative without a Git checkout

The locally prepared `qa01-934c84d8-linux-x64.tar.gz` contains only the reconstructed `work/` tree including the offline JAR, not Git history, reports or Docker images. It has not been uploaded. On an authorized machine, put it alongside a copy of this evidence directory. From their parent directory use this **instead of** the Git commands, then run the same gates below. [Extraction check](./receipts/roundtrip.txt): all files and hashes matched. Preserve file modes even under a restrictive umask; the containing temporary directory remains private.

```bash
set -euo pipefail
r=$PWD/2026-12-24-qa01-handoff
(cd "$r" && sha256sum -c SHA256SUMS)
a=qa01-934c84d8-linux-x64.tar.gz
echo "f04fefe530216831e119d8460c9b5ae88a0a69fddcea83abc347521b96911aa8  $a" | sha256sum -c -
job=$(mktemp -d)
mkdir "$job/bin"
tar -xzf "$a" -C "$job" --no-same-owner --same-permissions
gzip -dc "$r/receipts/inputs.sha256.gz" > "$job/inputs.sha256"
cd "$job/work"
sha256sum --quiet -c ../inputs.sha256
test "$(find . -type f | wc -l)" -eq 2196
PLANTUML_OFFLINE=1 make prepare-plantuml
```

### Local archive execution

Two separate [Make commands](./receipts/portable-owners.txt) ran from the extracted archive in `/tmp/tmp.KhzQsCmwI9/work/`. All 2,196 input hashes still matched after both commands. Docker recorded connection and disconnection on the internal network for each container. Both used `934c84d8` and exited 0 with complete accounting and export.

- [102/102 Core and HTTP cases](./receipts/portable-api-outcomes.json.gz): workspace and side-chat policy, extension ownership, Web server, terminal and extension HTTP behavior.
- [38/38 emitted CLI cases](./receipts/portable-cli-outcomes.json.gz): extension execution and terminal interaction, including release notes.

The [read-only report check](./receipts/portable-check.py.txt) matched native cases with Vitest JSON and compared file, ID, name and mode against the [previous selections](../2026-12-23-qa01-owner/README.md#focused-owners-on-47aa870a). No missing cases, retries, repeats or unhandled errors. These checks exercise the archive and Docker adapter on the original WSL2 host, not independent full gates.

## Run once per gate

Keep `$job` and `$r` from above. Use an isolated test machine with `/usr/bin/docker`, host Node and GNU tar. Verify the Docker context before proceeding. The [local Docker adapter](./receipts/docker.sh.txt) only adds the internal network to the two matching Make unit and parity containers. Do not mount personal state or provide credentials. Desktop uses its own network-disabled container. For independent diagnostics, keep the [Node pairs](../2026-12-22-qa01-gates/README.md#standalone-runtime-controls) and [WebAssembly pairs](../2026-12-23-qa01-owner/README.md#isolated-webassembly-control) separate from the gates. Preserve each child outcome. The pinned base is `node:24.15.0-bookworm-slim@sha256:4e6b70dd6cbfc88c8157ba19aa3d9f9cce6ba4703576d55459e45efcbc9c5f5d`.

```bash
export PLANTUML_OFFLINE=1
/usr/bin/docker context show
/usr/bin/docker network inspect qa01-a-isolated >/dev/null 2>&1 || /usr/bin/docker network create --internal qa01-a-isolated
test "$(/usr/bin/docker network inspect qa01-a-isolated -f '{{.Internal}}')" = true
install -m 755 "$r/receipts/docker.sh.txt" "$job/bin/docker"
export PATH="$job/bin:$PATH"
run() {
  local name=$1 rc=0; shift
  test ! -e "$job/$name.log"
  sha256sum --quiet -c ../inputs.sha256
  "$@" > "$job/$name.log" 2>&1 || rc=$?
  printf '%s %s exit=%s\n' "$(date -u +%FT%TZ)" "$name" "$rc" | tee -a "$job/ledger.txt"
}
run types make typecheck
run architecture make test-architecture
run desktop make test-accessibility
if [[ -d test-results ]]; then mv test-results "$job/desktop-reports"; fi
run browser make test-e2e IMAGE_TEST=ai-harness:qa01-independent E2E_DOCKER_ARGS='--init --shm-size=1g --network qa01-a-isolated' E2E_ARGS='--all-suites --update-snapshots=none'
run parity make test-parity RUN_ID=qa01-commit-focus-independent-parity
run root make test RUN_ID=qa01-commit-focus-independent-root
```

The ledger captures each Make status; completion of this shell sequence is **not** a success verdict. The sequence moves desktop results to `$job/desktop-reports/` before the browser command clears `test-results/`. Retain the original logs, native reports, HTML, failure traces, container and export receipts, even on nonzero exits. Do not share raw channels or secrets. Verify distinct attempts, module completion, unhandled errors, missing cases, retries, image IDs and actual container retirement. A missing terminal exit is not zero. Do not combine passes from different hosts, images or attempts.

# COV-02: locate the first negative branch count

**Prepared, not run on product bodies (2026-12-09).** This is a local diagnostic for one source file, not a workflow, a full coverage baseline or a proposed converter fix. The [calibration receipt](./evidence/cov02-capture-c3fc50ce.json) and [opt-in reporter](./diagnostics/cov02-capture.mjs) are bound to Vitest 5.0.3. Neither the ordinary runner nor coverage CI loads the reporter.

## Why this target

In [coverage run 47623439593](./evidence/coverage-pilot-47623439593.json), the absent `else` of the terminal-status guard in `packages/core/src/tools/shell-command-runtime.ts:317:6` had producer values −1 (shard 2) and −2 (shard 4). The merged branch hits were `[15, -3]`. Identify the guard by source hash, location, type and consequent (`active.snapshot.status = result.exitCode …`), **not** by branch index `42` alone. The cancel path at line 210 uses the same condition. The historical data does not identify which test contributed which hits.

Both the implementation and `shell-command-runtime.test.ts` are byte-identical between historical `a1e7170d` and reviewed `c3fc50ce`. The latter test file accounts for 17 actual passes in ordinary run 48148217458, shard 2. That run did **not** collect V8 coverage. The historical coverage blobs contain Istanbul counters, not original V8 ranges; replaying the blobs or adding a normal `onCoverage` reporter alone cannot recover the missing inputs.

## Where to observe

| Stage | What the observer preserves | Why it matters |
|---|---|---|
| `readCoverageFiles` → `onFileRead` | Matching script's ordered function/range/count arrays, URL, script ID and supplied wrapper offset, serialized before forwarding the callback | `mergeScriptCovs` can normalize its input **in place**. Delaying serialization can make a merged value look like an original window. These are provider-input windows, not per-test callback or subprocess evidence. |
| `onFinished(project, environment)` | Group boundary for the preceding windows | Vitest merges by URL within the group, then clears the accumulator. Do not combine different transforms. |
| `remapCoverage` input | Actual merged ranges, effective wrapper offset, transformed JavaScript and normalized source map received by the converter | The provider selects an offset from the windows; compare offsets and generated UTF-16 positions before interpreting hits. Conversion-time code is not an independent recording of code at worker execution time. |
| `remapCoverage` output / final `onCoverage` | Branch locations and hit vectors for the target, before and after the provider's map merges | The absent-else count is the count at the generated `if` minus the count at the consequent. `ast-v8-to-istanbul` 1.0.7 looks up normalized counts by start offset; a negative derived hit does not imply a negative inspector range. Final coverage precedes threshold reporting. |

## Calibration already performed

A Docker metadata process read the tracked TypeScript as **data**, transpiled it with a map and supplied two invented windows to the installed provider. It did not import the product module, invoke a test or request `Profiler.takePreciseCoverage`. After selecting line 317 rather than the other matching guard, the unobserved and observed conversions yielded identical full file maps. The supplied `(outer, consequent)` counts `(1, 2)` and `(1, 3)` became `(2, 5)` before conversion, then `[5, -3]` at the mapped branch. Both original windows were still available. These deliberately inconsistent counts test the reader; they do not explain the historical `[15, -3]`. The initial non-unique selector failure is retained in the receipt. The final observer also refused a synthetic two-spec admission.

## Proposed product capture — requires a decision

1. **One fresh local container**, using the retained image ID and dependency hashes in the receipt. Verify the base's physical inputs and restore the three committed sidebar overlays to obtain the `b1520b57` executable tree before admission. Verify the target, test, config, lockfile, provider, converter, and reporter bytes separately. Copy the reporter into `/app/.cov02-capture.mjs` in the disposable container only; keep `node_modules`, production code, package versions, CLI defaults and CI untouched. No host mounts, ports, credentials or uploads.
2. **One invocation, one file, 17 expected cases**; 2 CPUs, 8 GiB, `--init`, network none, 256 PIDs, `CI=true`, one worker, zero retries, `--bail=1`. Keep all assertions, per-case budgets, coverage includes, reporters and global thresholds. With a valid private invocation context and an empty output directory, run inside `/app`:

   ```bash
   node node_modules/vitest/vitest.mjs run packages/core/src/tools/shell-command-runtime.test.ts \
     --coverage --maxWorkers=1 --retry=0 --bail=1 --reporter=default --reporter=json \
     --reporter=/app/.docker/unit-outcomes.mjs --reporter=/app/.cov02-capture.mjs \
     --outputFile.json=/app/test-results/unit/vitest.json
   ```

3. **Bound and retain:** 180 s outer budget with TERM/5 s KILL; retain container state, runner exit/signal, JSON, native outcomes/progress, and console before removal. `onTestRunStart` requires precisely the named module. Check the 17 identities against the published ordinary catalog; missing or filtered neighbors are not passes. The directory `/tmp/cov02-shell-capture` must be newly created. Only the exact target URL is selected; require a single-target map and no embedded data-URL map in the converted code. The writer caps emitted output at 64 records, 2 MiB/record and 8 MiB total (not a heap limit). Read only regular bounded files. Keep source/map/raw ranges private; version hashes, coordinates and numeric summaries, not arbitrary source payloads.
4. **Fail closed on missing evidence.** Require the whole ordered window → group → remap-input/output → final chain, actual execution of the target (not an uncovered-file transform with no functions), matching source content/offsets and exactly one mapped guard. Preserve raw ranges and signed values. Validate the final record and original runner independently; an observer drop, unsupported map, ambiguous guard or incomplete capture means inconclusive even with runner exit 0. A threshold-only exit 1 is plausible for this narrow selection: verify native case pairs and the actual threshold diagnostic, retain exit 1, never call the command green. Unexpected native/assertion/setup failures stop further admissions. Do not run another file, shard, browser, retry or full CI to obtain the desired sign.
5. **Decision rule:** if the branch is negative, replay the retained windows in order, first separately and then merged, using the captured transform/map/wrapper and the same converter options. Compare generated guard/consequent positions and the two counts with each conversion, then with the final map. Changed offsets, missing per-window transforms or mismatched replays limit attribution. If nonnegative or absent, record non-reproduction or missing evidence respectively. Neither result repairs the original producer counters or the independent historical functions threshold (`9778/14132 < 70%`).

**Recommendation:** authorize the one local file before considering any whole producer shard. It can identify a conversion boundary with far less work, but it does not recreate a 175-file shard, worker ordering or historical inputs. Expanding beyond it is a separate choice. No push is needed for either the preparation or the proposed local capture.

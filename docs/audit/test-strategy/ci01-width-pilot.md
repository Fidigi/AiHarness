# CI-01 — bounded stock-width comparison

**Status: ORDINARY INTEGRATION VERIFIED; WIDTH-4 REFERENCE ELIGIBLE (2026-12-12).** [PR CI `49008248288`](./evidence/ci01-ordinary-49008248288.json) passes on the exact candidate tree. No numeric arm has been measured. The maintainer approved an envelope of **900 cumulative raw runner-minutes** and **up to 14 concurrent jobs** for the three comparison attempts below. This is a staged admission and acceptance budget, not a billing estimate or a guarantee about in-flight work. The ordinary PR/push checks, thresholds and timeouts are unchanged.

## What changes between attempts

Select `unit_partitions=4`, then `6`, then `8` in the same manual CI workflow on the **same frozen checkout**. Run sequentially, not together. Leave `coverage`, `performance` and `reproducibility` off: selecting a numeric width already requires the Istanbul producers and their matching coverage merge. The default `default` input is the ordinary stock four-way profile. Do not select `CI_WEIGHTED_UNITS`; its failed product profile is retained in [the audit](./AUDIT-1.md#164-execute-the-real-dense-weighted-lane-and-retain-its-failure-2026-12-12).

| Arm | Native Vitest shards | Browser jobs / unchanged dedicated owners | Maximum overlapping consumer jobs |
|---|---:|---|---:|
| Reference | 4 | Four ordinary Playwright partitions | 10 |
| First alternative | 6 | Same four and same owning configurations | 12 |
| Second alternative | 8 | Same four and same owning configurations | 14 |

Each unit job owns a fresh Docker container with its original worker/retry policy. The installed owner remains whole. Typecheck, architecture, production and the full four browser jobs remain required; no new cache or shared test image is introduced. Coverage merge waits for the selected complete native unit matrix and remains required by the experiment's separate `CI-01 comparison result` check. Its input binds checkout/run/attempt, exact expected widths and complete disjoint test ownership. Original artifacts are published unchanged. The experiment stages only required merge input files, losslessly compresses each native `vitest.json` for Docker copy, and decodes each report within the existing per-file limit. The staged tree retains the existing 256 MiB limit. Mixed, missing, oversize or corrupted evidence remains a failure.

## Stage gates and stop conditions

1. The maintainer performs the normal push to expose the executable workflow and waits for the ordinary PR result. That automatic run is not one of the three approved experiments. Do not use a docs-only push to launch anything. No assistant push or dispatch.
2. Start **only the numeric width 4 reference** on `feature/v0.1.2` while it points to `c9ea824bf6e1d80d5b1e1c8ed51232c5dc590226`. Use the numeric `4`, not `default`. Record attempt 1; do not retry an earlier failure, switch commit or dispatch twice. Between arms, wait for terminal status and verify the complete input/archive/native reports before admitting the next one.
3. Count all started-job elapsed seconds, including failed jobs. As **planning reserves**, hold 282 raw runner-minutes for width 6 and 299 for width 8 (rounded above the §160 high-residual scenarios); these are not guarantees. Don't admit another arm if verified elapsed plus the remaining reserves would exceed 900. Do not stop a native body mid-run solely to make the accounting fit. If a failure, missing/filtered/unreported case, asset limit, drift, timeout, unsafe resource condition, or budget breach makes the comparison inadmissible, stop the sequence and retain every outcome. No retries, caps enlarged, or more arms without a new decision.
4. Verify actual checkout and tree, installed Node/npm and Chromium package references, cache/build provenance, logged runner machine class/limits, artifact digests, native terminal reports, and merge integrity for the declared scope. Same source alone does not ensure equivalent runners/runtime; keep drifted results as separate observations rather than subtracting time. Hosted observation/collection follows the existing bounded dual-clock sampling and native-verification process.

## Evaluation and limits

Use native file/case identity equality for the full selected workload (currently 703 unit files, 12,373 unit and 916 browser cases), complete browser lifetimes, all coverage data and unchanged **68/55/70/70** thresholds. Keep the denominator and native failures visible; a successful merge cannot hide failed producers. Compare measured full workflow wall, raw summed job elapsed, actual critical prerequisite chain, dispatch delay, build/run/export and merge phases; distinguish cost from billing. The [historical sensitivity model](./evidence/ci01-distribution-50143d00.json) suggests about **824** raw runner-minutes in total, but these are not measured results of the experiment. No promotion without a clean comparable cohort and a reduced observed critical path inside the approved budget. A negative comparison is useful evidence and does not permit rollout or automatically close CI-01.

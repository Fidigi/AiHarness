# QA-01 — successful unit gate, one phone paging failure, reproducible test inputs

## Hosted disposition before the infrastructure change

[PR #8 CI `51767849035`, attempt 1](https://github.com/Fidigi/AiHarness/actions/runs/51767849035) ran 10:06:56–10:58:06 UTC on 2026-12-25. The 14 checkout logs match merge `06407671ef2728965715ee5068f4dcac6a45a86c`, with the exact tree `9e18e00a54a873b80e5a3dd4e0cbd8a9e495e66d` of `91bdec29582fa702cfed4b782fc60660fdd852f0`. The read-only observer collected all 11 native archives. No new dispatch or retry. See the [hosted receipt](./receipts/hosted.txt).

- **Units: 12,948/12,948**, complete across 710 modules. Both installed deadline cases, the two CLI trust cases and the corrected worktree lease case pass.
- **Required coverage: pass**, 10,804/15,400 functions (**70.15%**). Statements 71.79%, branches 67.72% and lines 76.10%. Valid counters, successful native merge, not diagnostic.
- **Browser: 1,255 passed / one failed**, all 13 native JSON/HTML reports and zero retries. Standard `1/5` has 211/211 with all 422 callbacks matched; Progress alone has 37/37. On `2/6`, the previous desktop EN paging failure passes; FR 320 case `83a872871e75b357f392-3453e09b18ef3262fd24` fails before the wheel gesture with **659px** from the tail, against `<1` at the original 5s limit. The [bounded trace receipt](./receipts/paging-320-trace.txt) shows the rendered, nonvirtual log and no earlier-history fetch. Trace SHA-256: `042d3f1471e105ffa10c05a3d0538f37be633f7c99f255170cb243aa7428ce1a`.
- PlantUML, production, TypeScript and architecture pass. `CI success` is **failed**. **QA-01 remains PARTIAL.**

## Local/CI alignment and phase boundaries

The five preceding hosted builds used Chromium `156.0.8078.159-1~deb12u1` on the same recorded GitHub runner OS image revision. The locally cached exact-`91bdec29` rebuild used `156.0.8078.129-1~deb12u1`. The [test Dockerfile](../../../../../.docker/Dockerfile.test) now pins the Node base by digest and installs Chromium, fonts and system dependencies from the 2026-12-25 signed Debian snapshot. The cold snapshot install resolves the hosted Chromium revision. It uses pinned Node CA roots until the Debian CA package is present; partial APT update failure is fatal. The first cold smoke, which tried HTTPS before supplying roots, failed and is retained separately. The production Dockerfile is unchanged.

The [local replay](../../../../../.docker/replay-ci.sh) requires an immutable, available Docker image ID, runs one ordinary shard without a rebuild, and keeps the original runner/export results in a new directory. A rebuild from frozen inputs is not the original hosted image archive. The ordinary workflow does not publish test-image archives. The host kernel, CPU, memory and scheduling are independent runtime variables. No new credential, registry, cache service or permission is introduced.

On the preceding `68921721` PR run, Standard `1/5` spent 30.97 of 43.33 minutes in the nested conversation quota fixture (35 long gaps between real quota probes); the two redundant probes per case against the default dev host consumed only about 2s of observed setup. The changed conversation fixture reserves the **same** protected-read and auth quota on its actual server only and now attaches timing for that owner. No service rate limiter, fixture quota, deadline, test body, or request assertion changes. The workflow retains bounded preparation, execution and export observations and records resources without enabling installed per-process telemetry by default. The [critical-path receipt](./receipts/critical-path.txt) keeps the browser and units/merge paths separate; reduced redundant requests do not establish a workflow speedup.

## Local controls, without merging attempts

- Exact frozen inputs pass the Docker build (**131 controls plus 10 packaging checks**), typecheck, and Actionlint. All **151 emitted Web files** match the previous qualified bytes. The dated snapshot desktop image passes **7/7**, including native zoom and real Orca/speech, with no changed approval PNGs.
- The four paging profiles pass locally on the pinned browser. A separate setup-order witness observes 524–650px of initial displacement before the draft, then a settled tail in all four cases. Neither reproduces the hosted failure or proves a product correction. A separate full Standard listing stops on a native `SIGSEGV`; console totals are not a complete native inventory.
- In a paired four-case conversation selection, the retained HTML shows **18 → 10 quota probes**: eight unused dev-server probes removed, all ten owned probes and all four timing attachments retained. The original command passes 4/4; the changed command reports **three passed, one failed** on a root-removal `ENOTEMPTY` after the final case. A separate two-case cleanup observation passes without reproducing the error. Preserve the affected command's failure; missing cause is not a classified regression or waiver. The two 85s selections do not establish a throughput gain.
- The separate installed profile runs three native cases, all passed. It records roughly 56.3s of shared packaging/install preparation (35.9s in seven child executions), and 2.57s/3.42s child execution for the two historical deadline cases; retirement is verified for each. This is a local selected measurement, not an installed-module acceleration or a new deadline. Keep the four unit shards.

### Native replays on the final frozen image

| Local replay | Terminal disposition |
|---|---|
| [Browser `6/6`](./receipts/replay-browser.txt) | Only Progress, **37/37**, zero unreported; native and Make 0. Complete HTML, JSON, accounting, image and export clocks. |
| [Covered unit `2/4`](./receipts/replay-unit.txt) | **3,534 passed / one failed**, all 178 modules and every case accounted, complete partial coverage blob and transport clocks. Native 1 / Make 2. |

Unit case `989839312_0_246` (`print/exhausted`) records a child `SIGSEGV`, code null, on the pinned local image. The hosted case passed before these infrastructure changes; the local runner itself completed its reports with zero unhandled errors and no OOM. This is not a worker loss, a deadline failure, or a proof that the runner profile caused the signal. Preserve the failed unit replay separately from the passing browser replay and installed controls. No unchanged retry, cross-attempt merge, reduced scope, or new hosted run.

See the [local control receipts](./receipts/local-controls.txt) and [receipt hashes](./SHA256SUMS). Raw working evidence: `/tmp/aih-ci-reliable.Uht54z/` and `/tmp/aih-qa01-91bdec29.04EmX4/`.

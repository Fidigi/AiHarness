# Audit Report — AiHarness Test Coverage, Reliability and CI Efficiency

> **Status: IN PROGRESS** (2026-12-01)
>
> Static assessment completed. GitHub Actions confirmed by the user; runtime baselines, repeated-run reliability measurements and coverage publication remain open. This report does not implement the recommendations.

## 1. Audit Reference

| Element | Value |
|---|---|
| Target observed | Repository test discovery/coverage, timeouts, reproducibility, parallel CI and report publication; lockfile-resolved Vitest/coverage-v8 5.0.3 and Playwright 1.63.0 |
| Audited instance | `09880957ae373987793dd878892796c2f7945ae5`; initially clean working tree. Changes during this audit are this report and audit navigation only |
| Audit date | 2026-12-01 |
| Pinned source | Internal checkout; origin `https://github.com/Fidigi/AiHarness.git` at the commit above |
| Detailed references | Source register in §8; tracked-file inventory in §7; external reporter contracts in §9 |

**Objective:** Identify actionable improvements to test signal, useful coverage, wall time and reporting without removing CLI/API/browser/installed evidence or masking failures through retries, larger deadlines or reduced assertions. Interpret “more files in CI” as more independently schedulable jobs/partitions, not simply more test files.

### Known Limitations

- This is source/configuration review plus tracked-file enumeration, not a fresh full-suite run, coverage collection or performance benchmark. No current percentage, slowest-test ranking, flake probability, speedup or root cause is asserted.
- Existing local `test-results/e2e-suites.json` contains only a successful `focused` process receipt, without commit/environment/timing provenance. It cannot establish complete-suite health. Existing generated reports are not linked as versioned evidence.
- No remote pipeline history, runner capacity, billing quota or authenticated CI analytics was available. On 2026-12-01 the user corrected the original GitLab wording and confirmed GitHub, matching the configured origin and checked-in GitHub Actions CI. No GitLab integration or migration is in scope.
- Historical native/compiler failures in `docs/ai/project-map.md` remain separate evidence. A signal, an ordinary assertion, quota waiting and an application timeout are different observations; none diagnoses the others.
- No application/test/CI configuration or assertion was changed. No rerun was used to convert a failure into success. Any later runtime campaign must pin source, image, tool versions, resources and all attempts.

## 2. Result

These statuses describe improvement criteria, not the percentage of tests passing or code covered. `ABSENT` means the specified deliverable is absent from the reviewed checkout/configuration, not that no developer has ever produced it elsewhere.

| Status | Count | Details |
|---|---:|---|
| `DONE` | 2 | Static discovery inventory recorded and GitHub Actions hosting confirmed |
| `PARTIAL` | 9 | Existing mechanisms need measurement, completion or alignment |
| `ABSENT` | 4 | Pinned coverage baseline, repeated-run dataset, cost telemetry and GitHub coverage publication are missing |
| `TO BE DEFINED` | 0 | Hosting scope resolved by the user's correction |
| `BLOCKED` | 0 | No audit-wide blocker; runtime execution remains outstanding |
| `IN PROGRESS` | 0 | No implementation batch has begun |
| `GAP ACCEPTED` | 0 | No improvement has been declined by an explicit final decision |
| **Total** | **15** | **13.3% closed: (2 + 0) / 15 × 100** |

### Summary by Surface

| Surface | Done | Partial | Absent | To define | Blocked | In progress | Gap accepted | Total |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Discovery and test boundaries | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 2 |
| Coverage | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 2 |
| Observability | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 1 |
| Reliability | 0 | 4 | 1 | 0 | 0 | 0 | 0 | 5 |
| Runtime cost | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 2 |
| CI distribution/publication | 1 | 1 | 1 | 0 | 0 | 0 | 0 | 3 |

## 3. Traceability by Surface

Priority is proposed implementation order, not measured incident frequency. Every completion condition requires source-bound evidence, not merely a configuration edit.

### Discovery and Coverage

| ID | Status | Priority | Finding and completion evidence |
|---|---|---|---|
| TST-01 | DONE | P1 | §7 enumerates tracked test/source files and owning runners against root/workspace configs. Counts explicitly distinguish files from expanded/runtime cases; inventory is complete for this static scope only. |
| TST-02 | PARTIAL | P1 | Root `npm test` includes true installed/process/HTTP tests as well as fast units. Node build/policy controls and browser/native accessibility have different runners. Define disjoint execution lanes with an exhaustive manifest; prove no missing/duplicate tests and retain source, emitted, installed, API and browser authority separately (§8 E1–E4). |
| COV-01 | PARTIAL | P0 | Root coverage globs match `.ts` only: all 65 tracked non-test Web `.tsx` sources are outside the configured denominator. Root test discovery also lacks `.test.tsx`, although Web's local config supports it; currently zero tracked `.test.tsx` files exist. Complete only after explicit TS/TSX source scope and test discovery agree, support/generated exclusions are justified and an unimported TSX control appears uncovered (§8 E1). |
| COV-02 | ABSENT | P0 | Thresholds exist but main CI never invokes `test:coverage`; no pinned current coverage report is available. `make test-coverage` uses `docker run --rm` with no copy-out/mount, discarding generated reports at container exit. Complete with an actual source-bound run, persistent reports even on failure, per-package lines/branches/functions/statements and a reviewed baseline (§8 E1–E3). |

### Observability and Reliability

| ID | Status | Priority | Finding and completion evidence |
|---|---|---|---|
| OBS-01 | PARTIAL | P0 | E2E has HTML/artifact collection and suite process receipts, but the canonical Playwright reporter is GitHub+HTML, not JSON/JUnit. Setting `PLAYWRIGHT_JSON_OUTPUT_NAME` does not activate a JSON reporter. Vitest jobs have neither configured machine-readable result export nor uploaded reports. Complete with case/setup durations, attempt identity, skipped/unreported distinction and reports retained for failed jobs (§8 E2–E4). |
| REL-01 | ABSENT | P0 | No checked-in repeatability campaign or source-bound repeated-run dataset establishes the reported “same test, different result” rate. Collect a bounded, predeclared repeated-run sample on fixed artifacts, retaining every outcome and order/seed/load condition. Report failure classes and sample uncertainty; do not claim a flaky-test list from searches or historical signals (§10). |
| REL-02 | PARTIAL | P1 | Several deadline layers coexist: process helpers, test/hook timeouts, 120s web-server readiness and 70s quota reservation fixtures. A linked-directory case explicitly waits 61s inside a 95s test. Audit each owner and measure setup/body/cleanup/quota separately. Complete with event-based readiness where appropriate and inner deadline + cleanup margin below its enclosing deadline; preserve tests whose elapsed time is itself the requirement (§8 E4–E6). |
| REL-03 | PARTIAL | P0 | Existing helpers preserve some code/signal evidence, but `installed-process.ts` rejects on its deadline immediately after `child.kill('SIGKILL')`, before observing close; signal metadata is logged separately and not in its public legacy result shape. Other process fixtures duplicate helpers with differing receipts. Verify process-tree retirement, settled cleanup and bounded value-free timeout/phase diagnostics for the actual affected helpers; do not infer leaked descendants merely from this static risk (§8 E5). |
| REL-04 | PARTIAL | P0 | Canonical E2E forces `--retries=0`, while base config says CI retries=2 and `trace: 'on-first-retry'`. Thus the normal base-inheriting canonical path produces no retry-triggered trace. Demo independently uses `retain-on-failure`. Align documented/direct/canonical policy and retain useful first-failure evidence without adding success-masking retries; qualify artifact bounds and failure paths (§8 E4). |
| REL-05 | PARTIAL | P1 | Test Node/npm are pinned, but Chromium/system packages come from apt without a fixed snapshot; production uses a floating Node26 image. Fresh ephemeral resources exist, but one CI worker versus host-default workers changes contention. Record exact image/browser/CPU/memory/runtime provenance and review env/global/timer/port/cleanup isolation only in implicated owners. Do not prescribe global JIT flags or claim runtime variance is the proven cause (§8 E3–E6). |

### Runtime Cost and CI

| ID | Status | Priority | Finding and completion evidence |
|---|---|---|---|
| PERF-01 | ABSENT | P0 | Current suite receipts omit durations and main CI has no persisted timing history. Measure queue/build/setup/body/cleanup/quota/artifact/merge cost and critical path before predicting savings. Complete with at least one full baseline plus a bounded repeated comparison on the same runner class; report both wall time and total runner-minutes (§10). |
| PERF-02 | PARTIAL | P1 | Nine main test/typecheck matrix jobs each invoke test-image construction; E2E then runs the full workspace build again, standard Playwright rebuilds Core, and installed tests separately rebuild/pack/install Core+CLI. Some rebuilds are redundant candidates, while independent installed-source proof is intentional. Evaluate content-addressed image/cache reuse and prerequisite separation with unchanged witness bytes, fork security and failure propagation (§8 E2–E5). |
| CI-01 | PARTIAL | P1 | Four isolated Vitest shards and four E2E partitions already exist with fail-fast=false. Unit work is file-sharded, with one 5,835-line installed test file; dedicated E2E lifetimes stay whole and the dispatcher hardcodes four partitions. Measure stragglers, then compare 4/6/8 jobs and cost; update matrix/dispatcher/guard tests together and prove exhaustive ownership. More workers in the same constrained container is not equivalent to more isolated jobs (§8 E2–E4). |
| CI-02 | DONE | P0 | On 2026-12-01 the user explicitly corrected GitLab to GitHub. GitHub Actions is the sole requested publication target, consistent with the existing origin/workflow. No mirror or migration is required. This closes only the hosting decision, not reporting delivery (§5). |
| CI-03 | ABSENT | P1 | Main GitHub CI does not collect/publish code coverage. Produce persistent HTML/JSON and useful line-detail data such as LCOV, plus a workflow summary with aggregate/per-package percentages and gaps. Publish test results separately (JUnit/structured data); raw artifact upload alone is not a PR coverage check. Export out of Docker, merge all shards correctly, enforce aggregate thresholds and include any required aggregate job in `ci-success`; use minimal permissions for fork PRs (§9). |

## 4. Convention for Future Audits

| State | Meaning |
|---|---|
| ABSENT | Required deliverable/evidence does not exist in the audited scope. |
| PARTIAL | A foundation exists but completion criteria remain unmet. |
| TO BE DEFINED | Product, hosting, security or scope decision is required. |
| IN PROGRESS | Implementation or verification is actively underway. |
| BLOCKED | An external blocker, owner and re-examination trigger are recorded. |
| DONE | The complete stated criterion has verified evidence. |
| GAP ACCEPTED | An explicit dated final decision declines delivery with justification and trigger. |

**Closure:** `(DONE + GAP ACCEPTED) / total`. Never count partial work, a passing retry, static inventory or one focused green as whole-suite qualification. Audit completion and remediation completion are different: this static review is delivered, but the improvement tracker remains open.

## 5. Decisions and Accepted Gaps

No accepted gaps. No permission is inferred to increase deadlines, enable blanket retries, suppress tests, lower coverage thresholds, regenerate visual baselines indiscriminately or remove installed/browser/account-isolation safeguards.

| Decision | Evidence / needed input | Direction |
|---|---|---|
| CI-02 hosting — resolved 2026-12-01 | User explicitly confirms GitHub, correcting the initial GitLab wording; existing `.github/workflows/ci.yml` and origin agree | Retain GitHub Actions. Publish coverage through workflow artifacts and summaries/checks as qualified below; no GitLab configuration, mirror or migration. |
| CI-01 budget | Acceptable PR wall-time target, concurrent runners and runner-minute budget | Measure present four-way baseline, then test 6/8 isolated jobs only where the critical path can shrink. |
| COV-01/02 gate | Reviewed TSX-inclusive per-package baseline and ownership of gaps | Do not reduce the denominator to preserve a flattering percentage; do not blindly enforce old TS-only thresholds against newly included UI. Record any temporary ratchet as an explicit decision. |
| REL-01 diagnosis | Bounded sample size, runner class and affected failure candidates | Preserve every attempt and outcome; a green diagnostic rerun never replaces the failed gate. |

## 6. Delivery Journal

| Date | ID(s) | Old → New | Evidence | Validation | Notes/decision |
|---|---|---|---|---|---|
| 2026-12-01 | TST-01, TST-02, COV-01, COV-02 | Unassessed → DONE / PARTIAL / PARTIAL / ABSENT respectively | Root/workspace Vitest configs, manifests, Makefile; §7 tracked inventory | `git status --short` clean at start; `git rev-parse HEAD`, `git remote -v`, `date -u +%F`; Node inventory over `git ls-files` executed | 700 root-matching test files; 65 Web TSX sources omitted by coverage globs. No runtime coverage percentage. |
| 2026-12-01 | OBS-01, REL-01–REL-05 | Unassessed → PARTIAL, ABSENT, PARTIAL, PARTIAL, PARTIAL, PARTIAL respectively | E4–E6; `test-results/e2e-suites.json` inspected as unqualified local evidence | Source reads and bounded `rg` searches for reporters/retries/timeouts/process signals; no tests executed | Static mechanism findings, not reproduced flaky cases or diagnosed compiler/application failures. |
| 2026-12-01 | PERF-01, PERF-02, CI-01–CI-03 | Unassessed → ABSENT / PARTIAL / PARTIAL / TO BE DEFINED / ABSENT respectively | E2–E5, external docs §9 | `.github`/GitLab-path inventory; source reads; Context7 queries for Vitest5.0.3 and GitLab reporting | Existing four-way partitioning retained. No CI or runner changes. |
| 2026-12-01 | All 15 IDs | States unchanged | This report, `docs/audit/README.md`, `docs/ai/project-map.md` | `make lint-docs` PASS (162 files / 2,133 links); `git diff --check` PASS; date-placeholder scan empty; Node count/unique-ID/path checks PASS | Proposed campaigns and example YAML are not executed validation. |
| 2026-12-01 | CI-02; CI-03 scope and all summary counts | CI-02 TO BE DEFINED → DONE; CI-03 remains ABSENT | User explicitly corrects GitLab to GitHub; §5/§9 and both navigation entries updated | GitHub documentation queried through Context7; `make lint-docs` PASS (162 files / 2,133 links); `git diff --check` PASS; Node checks PASS (15 unique IDs, 2 DONE / 9 PARTIAL / 4 ABSENT, 13.3% closure, report whitespace) | No CI implementation, external coverage service, broader token permissions or runtime credit; original review/query history retained. |

## 7. Inventory and Prefixes

Inventory is **tracked files**, obtained from `git ls-files` and suffix/path filtering on 2026-12-01; it is not expanded test-case count, actual discovery output or coverage.

| Owner | `.test.ts` | `.test.tsx` | Non-test `.ts` (excluding `.d.ts`) | Non-test `.tsx` |
|---|---:|---:|---:|---:|
| Core `packages/core/src/` | 281 | 0 | 247 | 0 |
| CLI `packages/cli/src/` | 211 | 0 | 70 | 0 |
| Server `packages/server/src/` | 131 | 0 | 70 | 0 |
| Web `packages/web/src/` | 73 | 0 | 94 | 65 |

- Root matching tests: 696 package `.test.ts` + four parity `.test.ts/.test.mjs` = **700 files**. The parity subset is already included by `npm test`; adding a whole separate parity CI lane without excluding it from the other lane would duplicate it.
- Tracked `e2e/**/*.spec.ts`: **88 files**. Special `.browser.ts`, parameterized cases, demo and native accessibility have their own configurations; 88 is not a canonical runtime-case total.
- Five tracked `.docker/**/*.test.mjs` and one `scripts/**/*.test.mjs` sit outside root Vitest discovery; some run during image preparation or architecture/demo commands. Preserve an explicit owner for each rather than assuming root Vitest means every repository test.
- Large file examples (content lines, final LF excluded): installed parity **5,835**, Server `web-server.test.ts` **2,694**, E2E `settings.spec.ts` **1,967**, `settings-drafts.spec.ts` **1,726**, `visual.spec.ts` **1,226**. Size is a review/sharding hint, not a measured runtime ranking.
- Lexical inventory across tracked test/spec TS/TSX/MJS files: **11** `waitForTimeout(`, **211** `setTimeout(` and **4** `test.setTimeout(` occurrences. These include guards and intentional temporal assertions; they are not 226 flaky tests and do not justify mass replacement.

| Prefix/term | Definition |
|---|---|
| TST-* | Discovery, execution boundaries and distinct contract evidence |
| COV-* | Instrumented source scope, baseline and gates |
| OBS-* | Structured reports and failure/timing evidence |
| REL-* | Repeatability, deadlines, lifecycle, diagnostics and environment |
| PERF-* | Measured critical-path/runtime cost and reuse |
| CI-* | Job distribution, hosting decisions and publication |
| Flake | Different outcomes under a documented controlled execution protocol; mechanism/cause still needs diagnosis |
| File versus case | One source file can expand to many tests; file-based shards cannot divide a single heavy file |

## 8. Source Register and Detailed Findings

| Key | Concrete paths | What was verified |
|---|---|---|
| E1 | `vitest.config.ts`, `packages/{web,cli}/vitest.config.ts`, `package-lock.json`, root/package `package.json` | Root serial CI worker, TS-only discovery/coverage, V8 text/json/html reporters and 68 statements / 55 branches / 70 functions / 70 lines thresholds; local/root configuration divergence |
| E2 | `.github/workflows/ci.yml`, `.github/workflows/demo-pages.yml`, `Makefile` | Four unit shards/four browser partitions; no main coverage step, unit artifact export or explicit main-job timeouts; separate conditional demo workflow; E2E artifacts retained, coverage container removed without copy-out |
| E3 | `.docker/Dockerfile.test`, `.docker/Dockerfile.prod`, `.docker/test-build.test.mjs`, `scripts/run-typescript.mjs` | Full product build prerequisite and emitted/asset checks; test Node24.15.0/npm12.1.0 versus floating production Node26; scoped compiler flags with no retry |
| E4 | `.docker/{run-e2e,e2e-suites,e2e-suites.test}.mjs`, `playwright.config.ts`, `demo/playwright.config.ts` | Nine suites, explicit four-partition plan, protected whole-suite ownership, zero canonical retries, repeated build, reporter/trace mismatch and process receipts |
| E5 | `tests/functional-parity/{installed-executable.test,installed-process,installed-process.test}.ts`, `packages/cli/src/cli/anthropic-tool-history-process.test.ts` | Outside-checkout rebuild/pack/install, 120s setup hook, installed declaration warmup/cache, bounded child output and differing deadline/close evidence |
| E6 | `e2e/fixtures/{test-budget,api-budget}.ts`, `e2e/linked-directories.spec.ts`, `e2e/tool-progress.spec.ts` | Genuine quota reservation, serial linked-directory lifetime and explicit 61s wait, bounded poll/retirement fixtures; not proof of flaky execution |

### Coverage Is Not All-Boundary Evidence

The existing V8 gate is useful for instrumented in-process TypeScript. It does not automatically measure emitted Node children, installed consumers, browser React execution or external service behavior. Even after including TSX, do not claim Playwright-covered UI in Vitest unless the corresponding execution is actually instrumented and merged correctly.

Publish separate coverage/contract dimensions: package line/branch/function coverage, changed-code gaps, critical-flow evidence across CLI/HTTP/browser, and installed artifact qualification. No percentage can replace semantic assertions about cancellation, secrets, persistence, no implicit writes or real codec/transport behavior. Treat mutation testing as a later bounded pilot on pure high-risk logic, not a new whole-suite gate before timing/reliability is understood.

### Deadline and Failure Taxonomy

Record assertion failure, test deadline, setup/hook deadline, child-process deadline, server-readiness failure, quota wait, native signal, worker crash, cancelled job and unreported cases independently. Log operation phase, elapsed budget, code/signal and bounded synthetic identifiers; never dump full environment, command arguments, auth headers or captured secrets.

`REL-02` does **not** recommend simply deleting the 61s wait: its purpose is preserving the real production limiter. Candidate improvement is isolated fixture-server ownership or header-driven inter-case quota admission, with the original cancellation/late-publication assertions intact. Temporal tests need real elapsed observation where it is the contract; pure clock policy can use controlled clocks, while genuine subprocess/browser boundaries must remain genuine.

`REL-03` should verify deadline cleanup before generalizing helpers: kill/await the owned process tree, settle listeners/timers once and prevent an old fixture from affecting the next test. Change only helpers implicated by evidence and retain public/private result compatibility.

Set explicit CI job deadlines from measured preparation and high-percentile execution costs, leaving time for cleanup and artifact export. Diagnose the phase that exhausted its budget before changing any case/hook limit. Blanket timeout increases, more in-container workers or repeated retries can make the signal worse rather than fix the cause.

### Parallelism and Build Economics

Main CI already permits two independent four-way matrices plus typecheck and production work, subject to account/runner capacity. `max-parallel: 4` on each matrix is not a four-job global cap. Queue time can increase if the runner pool is saturated.

Approximate critical path is `queue + preparation + max(partition work) + report merge`; total cost sums runner-minutes, including repeated image/build/server setup. No numerical saving can be derived from file counts. Unit file-sharding leaves a lower bound at the largest indivisible file; Playwright standard is fullyParallel, but dedicated/serial lifetimes cannot be arbitrarily spread across cases without replacing their ownership model.

First evaluate an immutable, commit/context-bound test image with approved cross-job cache/pull access. Do not trust caches from untrusted forks or reuse mutable product dist across source changes. Keep genuine installed-package rebuilding as its own witness unless a replacement proves exactly the same outside-checkout/source/package boundary. Then consider a measured split of the installed suite by actual contract families, sharing only appropriate setup within each isolated consumer; do not create a new general test framework or replay every expensive setup for every small case.

## 9. GitHub Actions Publication and External Contracts

GitHub Actions is the confirmed target (user correction, 2026-12-01). External documentation was consulted via Context7 on that date: Vitest served **v5.0.3**, and GitHub documentation corroborates artifact upload, job summaries and fork-PR permission boundaries. The earlier GitLab documentation query remains historical review activity only, not a current recommendation.

- [GitHub workflow artifacts](https://docs.github.com/en/actions/tutorials/store-and-share-data): retain generated coverage HTML/JSON/LCOV and machine-readable test reports using the repository's existing `actions/upload-artifact` convention. Downloadable HTML is useful detail, not automatically a hosted coverage dashboard or PR diff annotation.
- [GitHub job summaries](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands): write a Markdown coverage table to `GITHUB_STEP_SUMMARY`, showing whole-project and package line/branch/function/statement percentages, threshold outcomes and links to artifacts. Produce a small summary in the runner workspace after Docker export; do not assume the container can write the runner's summary file.
- [GitHub fork execution security](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target): preserve read-only PR test execution and secret isolation. Never switch to privileged `pull_request_target` execution of PR code merely to post coverage comments. Any optional Checks/PR-comment integration needs its own reviewed minimal-permission and untrusted-report handling.
- [Vitest coverage](https://vitest.dev/guide/coverage.html) and [reporters](https://vitest.dev/guide/reporters.html): include TSX explicitly; blob shards can be merged with `--merge-reports` into result/coverage reporters. Validate the installed version's exact flags, filenames and repository-relative source paths before delivery.

Proposed GitHub artifact step only, **not an executable complete job**:

```yaml
- name: Upload coverage evidence
  if: ${{ !cancelled() }}
  uses: actions/upload-artifact@v6
  with:
    name: coverage-aggregate
    path: |
      coverage/
      test-results/junit.xml
    retention-days: 7
    if-no-files-found: error
```

This presupposes reporters, Docker copy-out and any shard merge have actually produced those paths. Per-shard artifacts need distinct names. Configure collection to retain available diagnostics after failures without masking the original failing exit; missing required coverage must fail rather than silently presenting an incomplete result.

For sharded coverage, use unique shard paths and merge covered/uncovered counters on the common source denominator; never average shard percentages or sum duplicated source totals. Fail aggregate publication on a missing/cancelled shard rather than presenting partial coverage as complete. Apply whole-project thresholds at the aggregate scope, not independently to partial shards. Pilot merge behavior against an unsharded control. Include the aggregate result in the existing `ci-success` dependency/condition so required success cannot bypass the coverage gate.

GitHub does not consume GitLab's `coverage_report` YAML. A workflow summary, downloadable report, JUnit test report and PR line annotations are distinct deliverables. Start with artifacts and a native workflow summary under existing read permissions; choose an optional PR check/diff-coverage integration only after reviewing permissions, retention, base-commit comparability and fork behavior. Do not introduce Codecov or another external service/token as an assumed requirement.

## 10. Proposed Rationalization Sequence

| Phase | Deliverable | Acceptance / stop condition |
|---|---|---|
| 0 — Observe on GitHub | CI-02 resolved; structured per-case/setup/child/suite reports and first-failure traces | Failed cases, skips and missing workers stay visible; no added retries, assertions/deadlines unchanged; artifacts survive failure and do not expose secrets |
| 1 — Correct coverage | TSX-inclusive inventory, current package/branch baseline, persisted JSON/HTML/LCOV and test reports, native GitHub workflow summary | Unimported source counted; report paths survive Docker; no false claim of browser/subprocess instrumentation; reviewed threshold transition |
| 2 — Establish cost baseline | Build/setup/test/cleanup/quota/export/queue timings on a frozen full run | Pin source/context/image, browser versions, resources and worker count; full inventory and failures retained; no ranking from file size |
| 3 — Diagnose instability | Small declared sample of implicated tests, independent fixture lifetimes, then same-source order/load controls | Suggested initial sample: ten fresh attempts per selected candidate at fixed worker count; retain all ten, report counts and uncertainty, expand only when useful. Ten passes are not proof of no flakiness; reproduction is not a gate retry |
| 4 — Remove evidenced waste | Context-safe build/image reuse; readiness/cleanup repairs; measured contract-family splits | Same assertions and evidence boundaries; compare baseline/candidate durations and failure classes on equivalent runner/image inputs. No historical failure repaired by attribution alone |
| 5 — Scale distribution | Compare 4/6/8 isolated jobs with measured balancing and complete ownership guards | Reduced observed critical path within approved cost budget; stable suite membership; merge waits for every shard; dedicated lifetimes remain whole or are explicitly redesigned and qualified |
| 6 — Maintain signal | Per-owner failure/duration trend, branch-risk gaps and explicit temporary quarantine decisions if needed | Any quarantine requires approval, owner, expiry and visible failing nonblocking evidence; no silent skip or automatic acceptance of repeated failures |

Separate fast unit/pure-policy work from process/HTTP/installed, browser preview/live, production build and opt-in native-AT lanes. Selective PR lanes may be added only with a reviewed dependency map and a complete required baseline/scheduled campaign; do not omit authentication/security/session/installed tests because a file name looks unrelated. Review duplicated scenarios by the distinct boundary they prove, not by repeated assertion text.

### Validation Receipt

No runtime tests, performance campaign, coverage collection, pipeline modification or visual baseline update was executed during this audit. `make lint-docs` passed with 162 Markdown files and 2,133 local links; `git diff --check` passed. The date-placeholder scan returned no matches. Initial Node checks verified 15 unique traceability IDs and the then-current 6.7% closure, concrete source/test references, whitespace and lockfile versions. The user correction subsequently closes CI-02 and raises current closure to 13.3%; follow-up validation is journaled separately. These checks validate report consistency and links, not runtime test reliability or performance.

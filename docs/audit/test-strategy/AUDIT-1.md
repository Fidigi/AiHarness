# Audit Report — AiHarness Test Coverage, Reliability and CI Efficiency

> **Status: IN PROGRESS** (2026-12-01)
>
> Source review and the first authenticated GitHub CI failure inventory are recorded. Twenty repair criteria now complement the strategy work; no fix has been implemented or qualified. Repeated-run reliability, complete cost baselines and coverage publication remain open.

## 1. Audit Reference

| Element | Value |
|---|---|
| Target observed | Repository test discovery/coverage, timeouts, reproducibility, parallel CI and report publication; lockfile-resolved Vitest/coverage-v8 5.0.3 and Playwright 1.63.0 |
| Audited instance | Original source `09880957ae373987793dd878892796c2f7945ae5`; CI PR checkout `e9ef825e36f87b3128bb62b6d58328775e404d0f` has the same tree `8aa2069fdea61b90f8c07ee9d41b1bedf4494493`. Follow-up review starts at clean local `4d7d3655474c39f9bcd1708128a861258e76db1e`, whose changes since the original source are audit documentation only |
| Audit date | 2026-12-01 |
| Pinned source | Internal checkout; origin `https://github.com/Fidigi/AiHarness.git` at the commit above |
| Detailed references | Source register in §8; inventory in §7; reporter contracts in §9; authenticated CI run and versioned sanitized evidence in §11 |

**Objective:** Identify actionable improvements to test signal, useful coverage, wall time and reporting without removing CLI/API/browser/installed evidence or masking failures through retries, larger deadlines or reduced assertions. Interpret “more files in CI” as more independently schedulable jobs/partitions, not simply more test files.

### Known Limitations

- Initial work was source/configuration review plus tracked-file enumeration. Follow-up adds read-only analysis of one completed CI attempt, not a new local full-suite run, reproduction, coverage collection or controlled benchmark. Its timings/failures are source-bound observations, not a flake probability, stable performance baseline or causal diagnosis.
- Existing local `test-results/e2e-suites.json` contains only a successful `focused` process receipt, without commit/environment/timing provenance. It cannot establish complete-suite health. Existing generated reports are not linked as versioned evidence.
- Remote access was unavailable during the initial review. Authenticated `gh` access now supplies run `46592046842`, attempt 1, all eleven job logs and four Playwright artifacts (§11). Runner capacity/billing and a controlled historical comparison remain unavailable. GitHub is user-confirmed; no GitLab integration or migration is in scope.
- Historical native/compiler failures in `docs/ai/project-map.md` remain separate evidence. A signal, an ordinary assertion, quota waiting and an application timeout are different observations; none diagnoses the others.
- No application/test/CI configuration or assertion was changed. No rerun was used to convert a failure into success. Any later runtime campaign must pin source, image, tool versions, resources and all attempts.

## 2. Result

These statuses describe improvement criteria, not the percentage of tests passing or code covered. `ABSENT` means the specified deliverable is absent from the reviewed checkout/configuration, not that no developer has ever produced it elsewhere.

| Status | Count | Details |
|---|---:|---|
| `DONE` | 2 | Static discovery inventory recorded and GitHub Actions hosting confirmed |
| `PARTIAL` | 30 | Ten strategy foundations, including single-run timing evidence, plus twenty CI repair criteria remain incomplete |
| `ABSENT` | 3 | Pinned coverage baseline, repeated-run dataset and GitHub coverage publication are missing |
| `TO BE DEFINED` | 0 | Hosting scope resolved by the user's correction |
| `BLOCKED` | 0 | No audit-wide blocker; runtime execution remains outstanding |
| `IN PROGRESS` | 0 | No implementation batch has begun |
| `GAP ACCEPTED` | 0 | No improvement has been declined by an explicit final decision |
| **Total** | **35** | **5.7% closed: (2 + 0) / 35 × 100** |

### Summary by Surface

| Surface | Done | Partial | Absent | To define | Blocked | In progress | Gap accepted | Total |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Discovery and test boundaries | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 2 |
| Coverage | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 2 |
| Observability | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 1 |
| Reliability | 0 | 4 | 1 | 0 | 0 | 0 | 0 | 5 |
| Runtime cost | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 2 |
| CI distribution/publication | 1 | 1 | 1 | 0 | 0 | 0 | 0 | 3 |
| CI failure repair | 0 | 20 | 0 | 0 | 0 | 0 | 0 | 20 |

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
| PERF-01 | PARTIAL | P0 | §11 now preserves one failed CI attempt's framework timings: unit partition2 takes 2,472.22s, including 1,471.682s for installed-package tests. This demonstrates imbalance, not a stable baseline or achievable speedup. Suite process receipts still omit durations. Complete with separate queue/build/setup/body/cleanup/quota/export/merge measurements and bounded same-runner comparisons; report wall time and runner-minutes (§10). |
| PERF-02 | PARTIAL | P1 | Nine main test/typecheck matrix jobs each invoke test-image construction; E2E then runs the full workspace build again, standard Playwright rebuilds Core, and installed tests separately rebuild/pack/install Core+CLI. Some rebuilds are redundant candidates, while independent installed-source proof is intentional. Evaluate content-addressed image/cache reuse and prerequisite separation with unchanged witness bytes, fork security and failure propagation (§8 E2–E5). |
| CI-01 | PARTIAL | P1 | Four isolated Vitest shards and four E2E partitions already exist with fail-fast=false. Unit work is file-sharded, with one 5,835-line installed test file; dedicated E2E lifetimes stay whole and the dispatcher hardcodes four partitions. Measure stragglers, then compare 4/6/8 jobs and cost; update matrix/dispatcher/guard tests together and prove exhaustive ownership. More workers in the same constrained container is not equivalent to more isolated jobs (§8 E2–E4). |
| CI-02 | DONE | P0 | On 2026-12-01 the user explicitly corrected GitLab to GitHub. GitHub Actions is the sole requested publication target, consistent with the existing origin/workflow. No mirror or migration is required. This closes only the hosting decision, not reporting delivery (§5). |
| CI-03 | ABSENT | P1 | Main GitHub CI does not collect/publish code coverage. Produce persistent HTML/JSON and useful line-detail data such as LCOV, plus a workflow summary with aggregate/per-package percentages and gaps. Publish test results separately (JUnit/structured data); raw artifact upload alone is not a PR coverage check. Export out of Docker, merge all shards correctly, enforce aggregate thresholds and include any required aggregate job in `ci-success`; use minimal permissions for fork PRs (§9). |

### CI Failure Repair Backlog

Every FIX criterion below is **PARTIAL**: a concrete failure is observed and owned, but cause/correction/qualification is not complete. Groups are investigation units, not twenty proven independent root causes; one repair may resolve several. The [sanitized CI inventory](./evidence/ci-46592046842.json) preserves all 186 Vitest failure headings and 70 unexpected browser cases, including exact job/file identities. A matching symptom alone does not establish a shared cause.

| ID | Status | Priority | Observed failure, first owner and completion evidence |
|---|---|---|---|
| FIX-01 | PARTIAL | P0 | CLI/RPC startup reports `provider.canDiscoverModels is not a function` in invocation and held-overflow probes, including installed consumption. Inspect `packages/core/src/providers/model-catalog.ts`, the public provider contract and synthetic providers in `packages/cli/src/cli/fixtures/rpc-input-probe.mjs`/invocation fixtures. Establish whether the structural fixture or runtime admission is wrong; preserve contributed options, pure channels and installed ABI. Pass affected invocation/input/installed paths without disabling discovery globally. |
| FIX-02 | PARTIAL | P0 | Module-entry/manifest cases show `Package install-failed`, missing import evidence and unknown `--entry-probe`/`--manifest-probe`; a TypeScript-extension case unexpectedly finds package state. Start with `packages/cli/src/cli/{module-entry,extension-manifests,typescript-extensions}-process.test.ts`, Core `plugins/plugin-service.ts` and module resolution. Capture the underlying bounded install outcome before changing the loader; retain offline/install-script/trust/duplicate-suppression boundaries and reload recovery. |
| FIX-03 | PARTIAL | P0 | RPC compaction has 76/79 failing cases, with latches never reached/5s timeouts; navigation summaries are not called, and Core preparation/admission negatives also fail. Inspect CLI `rpc/rpc-controller.ts`, Core `sessions/{session-manager,compaction-generation,compaction-preparation}.ts` and named owning tests. First identify pre-provider admission/refusal, not merely the last timeout. Preserve native/structural/memory cancellation, getter nonexecution, captured writes, branch summaries and terminal branch-veto evidence. |
| FIX-04 | PARTIAL | P0 | QuickJS image cases and all four browser child-lifecycle variants surface `Custom session data is invalid.`; NVIDIA guest execution also errors but its cause is not yet established. Trace actual values/builders through Core `sessions/session-custom-data.ts`, `session-manager.ts`, code-mode store and Server subagent composition. Reconcile valid host data with bounded own-JSON admission, including omitted versus undefined fields; never relax prototype/getter/cycle/secret limits just to pass. Retain emitted, installed and child-browser proofs independently. |
| FIX-05 | PARTIAL | P1 | Fifteen `provider-request-options-flow.test.ts` cases observe zero legacy `registry.emit` start calls; implementation uses `emitScoped`. Align observation with scoped lifecycle semantics in `agent/provider-turn.ts` and the test, not a redundant product emission. Confirm refusal timing, signal/option identity, no getter execution, exact once-only start/error/completion and no retry. |
| FIX-06 | PARTIAL | P0 | Two offline credential tests throw `Must not read refresh settings`; `credentials.ts:949` spreads the options object before the passive gate, eagerly invoking its getter. Capture required data without evaluating forbidden refresh configuration under `allowRefresh:false`, retaining lifetime/provenance checks. Owning memory/encrypted tests must prove zero getter/fetch/command/store mutation and explicit later online refresh. |
| FIX-07 | PARTIAL | P1 | Two Core Responses WebSocket tests report request-failed/incorrect expected error, including reuse and no-SSE-after-event. Inspect `providers/index.test.ts`, transport selection and loopback fetch/WebSocket fixtures before assuming a network incident. Pass actual requested transport, socket reuse/delta and post-event no-replay controls without accepting an SSE fallback as equivalent. |
| FIX-08 | PARTIAL | P0 | Four emitted SSE-boundary cases and four corresponding installed cases fail response/persisted-error assertions. Inspect `cli/fixtures/stream-error-probe.mjs`, `stream-error-process.test.ts` and shared provider-turn/persistence. Preserve pre-output retry versus delivered-prefix terminal failure, one tool effect, redaction and restart framing. Do not equate these ordinary assertions with an observed native signal. |
| FIX-09 | PARTIAL | P1 | PTY editor-theme, keybinding, statistics and extension execution probes fail output/exit/reload expectations; some installed PTY cases exhaust the outer 5s budget despite longer child budgets. Inspect the exact fixture phase, locale, editor protocol, captured exit and evidence predicates. Retain real regular/fullscreen behavior and independent installed execution; change deadlines only after phase timing proves an invalid nesting, never by blanket increase. |
| FIX-10 | PARTIAL | P0 | All six `packages/cli/src/cli/tool-progress-child.test.ts` cases fail reading the `started` marker after the bounded wait. Inspect child disposition and readiness before the file read; determine whether startup failed or progress never began. Preserve producer backpressure, partial-failure persistence, abort acknowledgement versus settlement and exactly one durable result; no replacement with a fabricated marker. |
| FIX-11 | PARTIAL | P1 | Two terminal-component ownership tests call a retained old command after unload/replacement and receive `Extension registration has been retired.` Inspect `extensions/extension-registry.ts` and `terminal-component-ownership.test.ts`; align refusal expectations with generation authority while proving zero new component/factory work and one disposal. Do not re-enable a retired handler to satisfy the old assertion. |
| FIX-12 | PARTIAL | P1 | Passive `GET /api/mcp` unit route case receives500 instead of200. Inspect `packages/server/src/api/mcp-oauth-routes.test.ts`, its fake services and real route dependency contract. Restore the passive inventory proof with complete readonly fixtures or fix the route if it violates that contract; listing must still never acquire OAuth/runtime connections or execute commands. |
| FIX-13 | PARTIAL | P1 | `packages/server/src/api/nvidia-http.test.ts:82` receives `tool.isError=true` in the finite-guest path. Inspect the actual tool error plus host/credential/QuickJS composition; FIX-04 is a candidate dependency, not a proven cause. Preserve native request/accounting, safe store data, private provider retirement and encrypted cold restart with no borrowed host authority. |
| FIX-14 | PARTIAL | P1 | `settings-locale.test.ts` compares776 inventoried literals with775 expected. Identify the exact added/removed key and its eager/lazy EN/FR owner before updating the inventory. Preserve byte/placeholder equality, complete locale switching and feature allocation; do not replace exact equality with a subset assertion. |
| FIX-15 | PARTIAL | P1 | Thirty-five native-link, four row-copy and three Settings-draft cases reject actual lease/read-receipt POSTs as unexpected mutations. Their trackers currently broadly treat non-GET API requests as writes. Review `e2e/{native-session-links-live,session-row-copy-live,settings-drafts}.spec.ts`, `services/sidebar-state.ts` and the session lease route; assert exact approved metadata operations separately while retaining strict zero configuration/model/command side effects. Do not blanket-ignore POSTs or assume leases are read-only without checking authority. |
| FIX-16 | PARTIAL | P1 | Two model-cache cases see two notices instead of one after reload; a session-event lifetime case cannot find its initial reading projection. Inspect `e2e/{model-cache-live,session-event-lifetime}.spec.ts` and canonical window/notice ownership. Establish actual branch/window/API state before changing expected counts. Preserve once-only historical notices and terminal-frame reconciliation; these are two symptom families, not a proven single cause. |
| FIX-17 | PARTIAL | P1 | Six Settings administration cases miss expected uncertain-save alerts or time out, and six plugin-catalog captures differ from references. Inspect `components/PluginSettings.tsx`, package readback/error state and `e2e/{settings-administration,settings-administration-live,visual}.spec.ts`. Preserve withdrawal of stale controls, exact scoped writes and explicit recovery. Review actual/diff PNGs before any baseline decision; this review has not visually approved them. |
| FIX-18 | PARTIAL | P0 | Pending optional-form Stop is physically intercepted by `.session-info`; six message-metadata visual cases also time out on click, and one linked-directory revocation detaches while clicking. Inspect `agent.css`, `ExtensionInteractionBoundary.tsx`, message metadata markup and linked-modal owner independently. Restore real pointer/keyboard usability, scope retirement and focus; no `force:true` click or hidden-overlay removal merely in tests. Serial skips after linked failure remain unqualified. |
| FIX-19 | PARTIAL | P0 | Live package-extension journey receives HTTP429 while polling actual session state (expected200). Inspect `e2e/extension-execution-live.spec.ts` and its disposable-server/read-budget ownership. Budget/isolate the journey with real limiter headers and bounded waits; do not raise production quotas, retry an in-case429, disable endpoints or accept failure as success. |
| FIX-20 | PARTIAL | P1 | Functional parity `rpc-bash` expects streamed `parity`/exit0 but gets cancelled/exit130 without output. Inspect `tests/functional-parity/functional-parity.test.ts`, RPC fixture EOF/lifetime and shell settlement. Preserve genuine command execution, streaming and exact golden semantics; do not regenerate the golden to accept premature cancellation. |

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
| 2026-12-01 | PERF-01; FIX-01–FIX-20; all summary counts | PERF-01 ABSENT → PARTIAL; twenty new FIX criteria → PARTIAL | Run46592046842 attempt1, eleven job logs, four browser artifacts; sanitized inventory §11/E7; pinned source/PR-merge tree comparison | `gh run view`, direct job-log/run/artifact GitHub APIs and `gh run download` completed; source reads and bounded data-only report parsing; `make lint-docs` PASS (162 files / 2,136 links); `git diff --check` PASS; Node checks PASS (35 unique IDs, 2 DONE / 30 PARTIAL / 3 ABSENT, 5.7% closure, complete outcome reconciliation and retry0) | No tests rerun or code/CI fixed. The workflow's date-pattern scan reports only the known `GITHUB_STEP_SUMMARY` substring false positive; no unresolved date placeholders. Raw artifacts expire2026-12-08; no secrets/raw logs/image binaries versioned. |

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
| FIX-* | CI-observed failure family, owning investigation and correction/qualification criterion |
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
| E7 | [CI evidence inventory](./evidence/ci-46592046842.json), remote run/job links in §11 | Eleven raw job logs and four browser artifacts retrieved read-only; all failure headings, case totals, framework timings, raw-log/HTML hashes and artifact expiration preserved without raw secrets or local-only links |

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
| 0 — Observe on GitHub | CI-02 resolved; preserve §11 failure inventory and address FIX-* alongside structured reports/first-failure traces | Failed cases, skips and missing workers stay visible; no added retries, assertions/deadlines unchanged; artifacts survive failure and do not expose secrets |
| 1 — Correct coverage | TSX-inclusive inventory, current package/branch baseline, persisted JSON/HTML/LCOV and test reports, native GitHub workflow summary | Unimported source counted; report paths survive Docker; no false claim of browser/subprocess instrumentation; reviewed threshold transition |
| 2 — Establish cost baseline | Build/setup/test/cleanup/quota/export/queue timings on a frozen full run | Pin source/context/image, browser versions, resources and worker count; full inventory and failures retained; no ranking from file size |
| 3 — Diagnose instability | Small declared sample of implicated tests, independent fixture lifetimes, then same-source order/load controls | Suggested initial sample: ten fresh attempts per selected candidate at fixed worker count; retain all ten, report counts and uncertainty, expand only when useful. Ten passes are not proof of no flakiness; reproduction is not a gate retry |
| 4 — Remove evidenced waste | Context-safe build/image reuse; readiness/cleanup repairs; measured contract-family splits | Same assertions and evidence boundaries; compare baseline/candidate durations and failure classes on equivalent runner/image inputs. No historical failure repaired by attribution alone |
| 5 — Scale distribution | Compare 4/6/8 isolated jobs with measured balancing and complete ownership guards | Reduced observed critical path within approved cost budget; stable suite membership; merge waits for every shard; dedicated lifetimes remain whole or are explicitly redesigned and qualified |
| 6 — Maintain signal | Per-owner failure/duration trend, branch-risk gaps and explicit temporary quarantine decisions if needed | Any quarantine requires approval, owner, expiry and visible failing nonblocking evidence; no silent skip or automatic acceptance of repeated failures |

Separate fast unit/pure-policy work from process/HTTP/installed, browser preview/live, production build and opt-in native-AT lanes. Selective PR lanes may be added only with a reviewed dependency map and a complete required baseline/scheduled campaign; do not omit authentication/security/session/installed tests because a file name looks unrelated. Review duplicated scenarios by the distinct boundary they prove, not by repeated assertion text.

## 11. Authenticated GitHub CI Failure Baseline

### Provenance and Retrieval

Reviewed [run46592046842](https://github.com/Fidigi/AiHarness/actions/runs/46592046842), attempt1, `pull_request`, created2026-12-01T06:38:45Z, completed/updated07:24:41Z. Run API `head_sha` is `09880957`; checkout logs show the PR merge commit `e9ef825e36f87b3128bb62b6d58328775e404d0f`, with parents `b0797f5d` and `09880957`. Git object API and local `git rev-parse 09880957^{tree}` both give `8aa2069fdea61b90f8c07ee9d41b1bedf4494493`. This is evidence of equal tracked trees, not a claim that the two commit identities or environments are interchangeable.

The local follow-up commit `4d7d3655` adds audit documentation only since `09880957`; no product/test repair is hidden in this comparison. The CI failed before this follow-up; this review does not mark its failures corrected.

`gh run view --log-failed` returned only the final aggregate step, and `gh run view --job ... --log` returned an empty log for a failed unit job. Direct `gh api repos/Fidigi/AiHarness/actions/jobs/<job-id>/logs` returned the full individual logs. Do not infer missing failures from the initial abbreviated CLI result. All eleven job logs and the run log archive were then retrieved; four Playwright artifacts were downloaded without executing their HTML/scripts. Their embedded ZIP/JSON was read as bounded data to reconcile case outcomes and zero retry indices.

The [sanitized, versioned inventory](./evidence/ci-46592046842.json) is the durable reference: raw log SHA256/bytes, remote IDs/URLs, all186 failed Vitest headings, all70 unexpected browser identities and twelve HTML report totals/digests. Original source-language titles remain literal evidence; some Vitest names were truncated by its own output. No raw channels, request headers, environment, session payloads or image binaries are committed. Raw browser artifacts are currently scheduled to expire on **2026-12-08**; their API digests/IDs and the source-bound summary remain recorded, but later readers must not assume remote attachments persist forever.

### Unit/Process/Installed Results

| Partition / job | Files failed / passed | Cases failed / passed | Vitest duration |
|---|---:|---:|---:|
| [1/4 —142452023457](https://github.com/Fidigi/AiHarness/actions/runs/46592046842/job/142452023457) | 6 /169 | 99 /2,896 | 1,193.26s |
| [2/4 —142452023054](https://github.com/Fidigi/AiHarness/actions/runs/46592046842/job/142452023054) | 10 /165 | 40 /3,338 | 2,472.22s |
| [3/4 —142452023413](https://github.com/Fidigi/AiHarness/actions/runs/46592046842/job/142452023413) | 5 /170 | 15 /3,560 | 1,037.51s |
| [4/4 —142452023331](https://github.com/Fidigi/AiHarness/actions/runs/46592046842/job/142452023331) | 5 /170 | 32 /2,331 | 1,128.85s |
| **Total** | **26 /674 (700)** | **186 /12,125 (12,311)** | Separate processes; do not add durations to claim critical-path wall time |

`installed-executable.test.ts` alone reports459 cases,16 failures and **1,471.682s (~24.5min)** in partition2: approximately59.5% of that partition's framework duration. It is longer than every other entire unit partition in this attempt. This substantiates the file-shard bottleneck; it does not prove splitting it will save24.5min because independent consumer setup and shared prerequisites must remain valid.

### Browser Results

Counts come from twelve downloaded report payloads, cross-checked against job output. `unexpected` means failed in this attempt; every recorded result uses retry0. A `flaky:0` report with retries disabled does not prove repeatability.

| Partition / job | Suite | Passed | Failed | Skipped / did not run |
|---|---|---:|---:|---:|
| [1/4 —142452023633](https://github.com/Fidigi/AiHarness/actions/runs/46592046842/job/142452023633) | Standard | 159 | 2 | 15 |
| 1/4 | Interactions | 69 | 1 | 0 |
| [2/4 —142452023395](https://github.com/Fidigi/AiHarness/actions/runs/46592046842/job/142452023395) | Standard | 139 | 37 | 0 |
| 2/4 | Pane | 19 | 0 | 0 |
| 2/4 | Linked owning suite | 44 | 0 | 0 |
| [3/4 —142452023461](https://github.com/Fidigi/AiHarness/actions/runs/46592046842/job/142452023461) | Standard | 161 | 14 | 0 |
| 3/4 | Locale | 11 | 0 | 0 |
| 3/4 | Workspace | 17 | 0 | 0 |
| 3/4 | Title | 2 | 0 | 0 |
| [4/4 —142452023540](https://github.com/Fidigi/AiHarness/actions/runs/46592046842/job/142452023540) | Standard | 159 | 16 | 0 |
| 4/4 | Progress | 37 | 0 | 0 |
| 4/4 | Demo | 8 | 0 | 0 |
| **Total** | **910 cases** | **825** | **70** | **15** |

All four unit and four browser jobs fail. Typecheck/architecture job142452023363 and production build job142452023486 succeed. Final `CI success` job142472194727 fails because its dependencies fail; that aggregate refusal is correct, not a separate application defect. The15 serially unexecuted cases comprise **6 package-extension cases** in `extension-execution-live.spec.ts` and **9 linked-directory cases** in `linked-directories.spec.ts`. Both groups must be exercised after repair; neither is credited from the separate44-case linked host suite.

### Evidence Interpretation and Implementation Order

1. **Start with high-fan-out semantic blockers:** FIX-01/02 startup and fixture/provider contracts; FIX-03 summary admission/latches; FIX-04 valid custom-data construction; FIX-06 passive getter refusal. Some causes may overlap, but preserve each case family until proved resolved.
2. **Reconcile stale evidence owners without weakening contracts:** FIX-05 uses legacy `emit` while production uses `emitScoped`; FIX-11 retained command refusal needs generation-aware expectations; FIX-15 must distinguish approved metadata POSTs from actual configuration/model mutations. The report's targeted source reads support these concrete mismatch candidates, not a license to rewrite all failing tests.
3. **Investigate independent failures:** transport/SSE boundaries, PTY/frame/exit timing, progress readiness, MCP inventory, locale allocation and NVIDIA finite guests retain separate acceptance. Error strings are not a native-crash diagnosis; raw failure code1/null-signal is not SIGSEGV.
4. **Repair actual usability and quota evidence:** Stop's pointer interception is visible in the Playwright call log; extending timeout or force-clicking would hide it. Real429 in the package journey requires fixture quota isolation/admission, not production-policy relaxation. Screenshot failures require original expected/actual/diff review; no visual cause or baseline update is approved here.
5. **Validate locally in Docker, then in CI:** reproduce a selected family against the pinned source with retained first-failure evidence, apply one focused correction, and rerun its owning unit/emitted/installed/browser controls. Preserve original full-run failures and all subsequent commands. Final qualification must include the complete standard/dedicated suites, the15 previously unexecuted cases and both build/typecheck boundaries; a targeted green does not close an entire FIX criterion.

Example future commands, **not run by this review**:

```bash
make test TEST_ARGS='packages/core/src/providers/offline-policy.test.ts'
make test TEST_ARGS='packages/cli/src/rpc/session-compaction-lifecycle.test.ts'
make test-e2e E2E_ARGS='--config=e2e/interaction-queue.config.ts -g "pending optional form"'
```

Do not change original assertions, case budgets, retry counts, output ceilings, secrets policy or golden/screenshot references merely to make the current failures disappear. Any necessary fixture/oracle correction must identify the new authoritative contract and retain the original safety invariant. No application/test/CI files were changed during this evidence review.

### Validation Receipt

No local runtime tests, repeated-run performance campaign, coverage collection, pipeline modification or visual baseline update was executed during this audit. The original source-only review and hosting correction validated15 criteria at6.7%/13.3% closure; those journal entries remain historical. The latest read-only CI review validates35 unique criteria at5.7% closure (2 DONE /30 PARTIAL /3 ABSENT), all186 failed Vitest headings, all70 unexpected browser identities,825 expected cases and15 unexecuted cases, retry0 and existing failure paths. `make lint-docs` passes with162 Markdown files and2,136 links; `git diff --check` passes. The literal workflow date scan now matches `GITHUB_STEP_SUMMARY` only (a reviewed substring false positive, not a date placeholder). These checks validate source-bound evidence/report consistency, not a local reproduction, implemented correction or fresh passing CI.

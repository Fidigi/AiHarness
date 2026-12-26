# QA-01 — qualification of `996c3e7a`

**2026-12-24.** Commit `996c3e7a53775b3419194c0e854c3a0bd6f8be51` on `feature/v0.1.3` has Git tree `d20c6cfd230eebd8717ca1a894db9c6298ba7ae9`. The local checkout was clean when frozen. All 16,898 inputs, including the offline PlantUML JAR, were checked before and after the commands. The 2,196 entries outside top-level `docs/` match the [portable archive](../2026-12-24-qa01-handoff/README.md#local-archive-execution). The cached Make build produced the same `934c84d8` test image. [Evidence hashes](./SHA256SUMS).

## Local desktop accessibility

[7/7 passed](./receipts/desktop.txt) on desktop derivative `319e34bb`. `make test-accessibility`, its container, the desktop session and Chromium all returned 0, without retries. Native zoom, Orca and Speech Dispatcher produced positive evidence, including non-silent recorded audio. The Settings zoom, Keep/Discard and focus-return case completed; its earlier worker loss on `0387dc55` remains a failure of that invocation. This automated Linux check does not cover human usability or other screen readers.

## Local parity

[530 passed, two failed, zero unreported](./receipts/parity.txt) in `make test-parity`, invocation `676e5fc0-8edf-4b87-8572-16405374c97f`. The [container](./receipts/parity-container.json) exited 1 without a container OOM kill; Make returned 2. [Export](./receipts/parity-export.json) and [accounting](./receipts/parity-accounting.json.gz) completed, with no unhandled errors. A local observer initially looked outside the `parity-` prefix. Correcting only the report path allowed the [same read-only check](../2026-12-23-qa01-owner/receipts/card-pair.py.txt) to match the [collection ledger](./receipts/parity-progress.jsonl.gz), [outcomes](./receipts/parity-outcomes.json.gz) and Vitest JSON. No tests were restarted.

| Installed case | Native result |
|---|---|
| `989839312_0_47`, [fullscreen/queues](../../../../../tests/functional-parity/installed-executable.test.ts#L495) | Node probe `SIGSEGV`, null exit code. This is not a recorded exit of the nested PTY itself. |
| `989839312_13`, [mixed OpenRouter SDK](../../../../../tests/functional-parity/installed-executable.test.ts#L3881) | TypeScript compiler `SIGABRT` checking `router-mixed-public.ts`. The subsequent runtime check cannot be inferred. |

The installed file completed 480/482 cases; the other three files passed 50/50. Both failed identities passed in the older `ca3d99de` invocation. This comparison does not waive either signal. Raw local workspace: `/tmp/aih-qa01-996c3e7a.mlELaC/`.

## Independent Linux CI

The user push updated [PR #8](https://github.com/Fidigi/AiHarness/pull/8) and triggered [ordinary CI attempt 1](https://github.com/Fidigi/AiHarness/actions/runs/51551661944) at 09:04:53 UTC. The [GitHub merge commit](https://github.com/Fidigi/AiHarness/commit/300af39a5b922492d74177f2b18de6647e711d3b) has the same tree as the head. This is a pull-request run, not a manual dispatch. The workflow runs four covered unit partitions, four browser partitions, production build, types, architecture and coverage merge. The unit partitions include the functional parity files, not a separate `make test-parity` invocation. **The run ended in failure at 10:16:04 UTC.** Fourteen five-minute observation batches retained the [terminal jobs and eight available test/coverage archives](./receipts/hosted-review.txt); the ninth expected archive, browser partition 1, was absent. The [report reader](./receipts/hosted-inspect.py.txt) checked archive digests, Git context, native case identities and terminal receipts. Twelve checkout logs name the same merge SHA. Types, architecture, PlantUML, production and all four unit partitions passed. WSL2 failures remain part of the local invocation.

| Hosted browser partition | Recorded outcome |
|---|---|
| 1 | Started 262 Standard cases. The GitHub step reached its 70-minute deadline. No artifact or terminal case ledger; do not infer a native signal, totals or Interactions admission. |
| 2 | Standard 257/262, Pane 19/19, Linked 45/45. Complete accounting and export. |
| 3 | Standard 260/261, Locale 11/11, Workspace 17/17, Title 3/3. Complete accounting and export. |
| 4 | Standard 261/261, Progress 37/37, Demo 8/8. Complete accounting and export. |

The available browser reports account for **918 passes and six failures**, not a full browser aggregate. No rerun or new dispatch. Raw hosted workspace: `/tmp/aih-qa01-996c3e7a.mlELaC/hosted/`.

[Partition 1 discovery](./receipts/partition1-plan.txt) used the original test image with Playwright `--list --shard=1/4` and no network. It listed 262 Standard declarations in 19 files, no attempts, and no overlap with the three reported Standard partitions. All 262 identities match the earlier `d6894082` Standard report. Those earlier case durations sum to 14.19 minutes, and 259 historical quota timing attachments separately record 10.1 minutes of admission, 10.08 in `extension-execution-live.spec.ts`. Do not add these figures as a wall-time estimate or attribute the hosted 70-minute timeout to quota: partition 1 has no actual timing ledger.

### Installed cases and coverage

The four unit reports contain **12,938 passes across 708 modules** with complete accounting and exports, zero retries and no unhandled errors. [Identity comparison](./receipts/hosted-root-identity.txt) with the earlier local Root joins 12,931 cases by file, ID, full name and mode: 12,900 passed in both; all nine earlier failures and 22 missing outcomes passed only in the hosted comparison. Seven constructor-interpolated names differ under instrumentation; their file/ID/mode matches are reported separately without changing either catalog. The [archived partition-2 report and coverage metadata](./receipts/coverage-and-installed.txt) independently match the GitHub merge SHA and run attempt. Both `989839312_0_47` and `989839312_13` passed on Linux with no retries, as part of the 482 installed cases. This does not rewrite the local Parity result or turn the covered unit partition into a separate `make test-parity` command.

The native merged coverage result is **68.81% of functions** (10,597/15,400), below the unchanged 70% gate. Lines 74.42%, statements 70.36% and branches 66.51% meet their thresholds. The merge has valid counters and a native exit of 1, without a signal or a diagnostic-only merge. At this denominator, 183 additional functions would need coverage. This is a separate numerical failure, not a local native-process failure. No thresholds, source scope or coverage backend were changed.

### Project trust admission in four browser cases

[Hosted partition-2 traces](./receipts/hosted-e2e2-traces.txt) show two 409s at project-package install and no project command request from either external-usage case after HTTP 200 on reload. The two test groups assumed trust from other cases; the sharded owner did not have that precondition. [On a fresh source host](./receipts/trust-fixture.txt), the original selection reproduced the same two 409s and two 30-second timeouts. With only [explicit approval of the fixture workspace](../../../../../e2e/interaction-live-boundary.spec.ts) in both test cases, the same four identities passed in EN and FR. That was a source-file overlay on `934c84d8`. The production trust and receipt policy, quota, expectations and case deadlines are unchanged.

A separate frozen build and workspace/parity type checks passed on `417f45cf`. The broader source-owner selection then exited 139 in startup before test reporting; neither JSON nor test-results were available. Keep that command failed and unaccounted. The four targeted overlay passes do not clear it or the hosted failures.

### Cleanup and reading position

- The Baseten Nemotron VL Settings case failed on `ENOTEMPTY` deleting its disposable directory, not on the PNG or thinking assertions. The [isolated case](./receipts/hosted-remaining.txt) passed on `417f45cf`; no specific late writer was identified, and no removal retry or application fix was added.
- The reading-position failure occurred on return from the neighboring session, before reload. Its [retained trace](./receipts/hosted-remaining.txt) records `scroll-session-message-44`, top 3,167 and offset 15 before navigation and before returning. The original drift assertion measured 96px (limit <35px). The first isolated attempt passed on `934c84d8`. The hosted 96px result is retained; the later local comparison below isolates one mechanism, not the exact hosted schedule.

### Deferred scroll snapshot

[Metadata from the two original traces](./receipts/scroll-compare.txt) shows the hosted snapshot after returning at scrollTop 3,071, versus 3,167 saved before returning. Numeric-only overlays on the retained image placed the reader near the same synthetic marker and observed a separate 48px drift: live anchor offset −33, persisted offset +15, restored offset +15. The app returned to the saved value, not the reader's last geometry. A separate overlay that took the snapshot at the existing deferred save stored −33 and had zero measured drift on return and after reload.

`ChatView` now resamples the current anchor at the existing 180ms deferred save, after virtual measurements and reader controls have had time to move the visible row. It does not change the follow state, expiry, ownership checks, before-hide flush, settling lease or the 35px original assertion. The owning [browser case](../../../../../e2e/sessions.spec.ts) keeps real wheel input and checks both the saved ID and its offset. The strengthened assertion [failed against the old product](./receipts/scroll-compare.txt) with the same +15/−33 mismatch. No extra cases or screenshot references were added. Raw workspace: `/tmp/aih-qa01-scroll-next.JyXM29/`.

[Fresh candidate `b1b817df`](./receipts/scroll-candidate.txt) passed the build, workspace/parity types, eight architecture controls and scan, 12/12 scroll-ownership unit tests and 7/7 source-host browser cases (three history/navigation and four trust-dependent cases). The [same image's emitted-host selection](./receipts/scroll-integrated.txt) passed 5/5: the combined linked-worktree journey and all four rich-reading profiles. No retries or snapshot updates in either browser command. Eager gzip: **184,295/184,320 bytes**. The first failures remain separate. This does not resolve the Baseten cleanup, the unreported browser partition or the hosted coverage deficit.

### Live evidence for the missing browser shard

The fixture-trust and deferred-scroll corrections are in local commit `356f685d4a9dbcb6f226ac4e228c778bb520f61a`. The follow-up adds one [case progress reporter](../../../../../e2e/fixtures/ci-case-progress.ts) to the stock first Standard shard only. It emits native Playwright begin/end callbacks with the case ID and retry; end includes status and duration. It does not record titles, output, error payloads or attachments. Invalid IDs are represented as null. Output is capped at 1,023 records plus one truncation notice, enough for the 262 planned cases. The native JSON, HTML, annotations, timeout, retries and shard topology are unchanged.

[Local controls on `42911b44`](./receipts/partition1-progress.txt) passed the fresh build, 10 packaging and 130 build controls (including shard ownership), workspace/parity types, and strict reporter/config type checks. Two completed synthetic runs kept JSON and HTML; only the enabled run printed begin and end. A separate disposable held run was deliberately killed after its begin marker: exit 137, marker retained, no end marker or final JSON/HTML. A synthetic overload guard preserved the bound and omitted sentinel titles and streams. Begin is a callback observation, not proof of test-body entry; an unmatched marker is not a terminal failure count. This diagnostic can localize a future loss, not recreate the missing evidence or turn run `51551661944` green. No new hosted execution. Raw workspace: `/tmp/aih-qa01-progress-next.IWrkwz/`.

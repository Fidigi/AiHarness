# Dirty worktree removal and recovery during parallel work — QA-01 (bounded)

Candidate `dac3299d4780e65835326117be022b2ca8a6ceae` ([Docker image](./receipts/dac3299d-image.txt)) extends the [native browser scenario](../../../../../e2e/conversation-live.spec.ts) from the [checkout-scoped Files and PTY lot](../2026-12-12-parallel-checkout-files-pty/README.md). Code changes are test-only. Existing standalone tests cover dirty worktree admission and missing-checkout recovery; this lot verifies them together after B is stopped while the exact A run, attached draft and PTY are still live.

A disposable tracked edit makes B dirty only after B's targeted Stop. The browser accepts the first confirmation but declines the separate dirty-force confirmation; HTTP returns `409 force-required` and the dirty bytes and removal control remain. The next attempt accepts both prompts; the [request receipt](./receipts/force-removal.json) records two non-force `409` responses followed by one explicitly confirmed force `200`, all scoped to A as the requester and B as the target. B's checkout disappears, but Git still returns the exact committed B file from `parallel-b`. The existing occupied-worktree veto earlier in the scenario still refuses B while its run is active.

In a separate FR narrow tab, B's removed address opens its own read-only conversation and has no composer. The recovery form submits the exact missing source and an explicitly chosen existing disposable destination, returning `201` and a new session ID. Opening that link does not rebind the source, recreate B, admit execution trust, launch a model run or open a PTY. The recovered conversation contains B's original user entry; the source journal is byte-identical across the copy. A remains on its original running exchange with the original mounted xterm, terminal ID and draft/attachment. Observed browser Stop traffic still contains only B's exact run; no terminal create, input or delete occurs in that interval.

| State | Capture |
|---|---|
| A and its original native dock, EN / dark / 1440 × 900 | [A with Files and PTY](./captures/en-dark-1440-a-files-terminal.png) |
| B before its targeted Stop, FR / light / 1280 × 900 | [B reads its own source](./captures/fr-light-1280-b-own-source.png) |
| B after removal, FR / light / 390 × 844 | [Read-only history and focused destination](./captures/fr-light-390-recovery-form.png) · [Independent copy link](./captures/fr-light-390-recovery-ready.png) |

The narrow view identifies the missing checkout, wraps the historical identifier and names the explicit recovery action with no live composer. Historical file-link Markdown is shown as literal text in this view. The [pinned Pi Web worktree menu](../2026-12-06/pi-web/workflows/disposable-worktree-lifecycle-worktree-menu.png) is a desktop action-placement reference, not a matching recovery view. AiHarness retains separate destructive confirmation and read-only recovery, not an inline operation from its file tree. The 390 px review is a viewport check, not physical touch or OS-keyboard evidence.

## Verification

- The [overlay](./receipts/overlay.log) on `52142bba` passed before the additional recovery POST and destination trust checks; the frozen run includes them.
- Frozen archive with pinned offline PlantUML: [build](./receipts/dac3299d-build.log), [workspace/parity typecheck](./receipts/dac3299d-typecheck.log), [combined journey](./receipts/dac3299d-focused.log), [eight Core/HTTP owner cases](./receipts/dac3299d-owners.log), [one disposable Git HTTP case](./receipts/dac3299d-worktree-http.log), [three browser neighbors](./receipts/dac3299d-neighbors.log), [two PTY neighbors](./receipts/dac3299d-terminals.log), [six unchanged PTY visuals](./receipts/dac3299d-visual.log).
- The [whole dist comparison](./receipts/web-manifest-comparison.txt) retains 140 identical paths and hashes vs `52142bba`; [budget](./receipts/dac3299d-budget.log) passes at the identical 184,318 / 184,320 B eager gzip. [Runner](./run.sh) and [checksums](./SHA256SUMS) bind these artifacts. Tests use disposable Git, synthetic credentials and loopback transport.

QA-01 remains PARTIAL. The integrated journey still lacks child navigation, the older/archived search step, the complete settled matrix and equivalent-state Pi Web visual coverage. No new claim for WT-03/04/05, which keep their recorded scoped acceptance.

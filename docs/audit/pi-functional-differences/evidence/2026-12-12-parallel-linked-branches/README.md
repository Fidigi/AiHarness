# Two API-created linked worktrees in the parallel journey — QA-01 (bounded)

Candidate `07203df5f4aa9356f58a4b4432a31eb195876918` ([Docker image](./receipts/07203df5-image.txt)) extends the [real-Git scenario](../../../../../e2e/conversation-live.spec.ts) following the [older-history search lot](../2026-12-12-parallel-older-search/README.md). Previously the combined journey used `main` for A and one linked checkout for B. It now creates `feature/a` and `feature/b` from the disposable main branch through the real worktree API and checks separate canonical paths and one Git project ID through workspace validation. Fixture trust uses the existing explicit decision endpoint, not inherited execution authority.

The grouped project library identifies both linked branches by path. The [removal receipt](./receipts/force-removal.json) records `feature/a` as the requesting checkout and `feature/b` as the exact removal target. With distinct committed bytes at the same relative path, A hosts its run, side conversation, child preview, attached draft, Files and original PTY; B reopens in a separate tab and reloads in its own checkout. B's older-history detour returns to its original run before the sole targeted Stop. B's dirty removal, after separate force confirmation, removes only B's worktree and retains the `feature/b` branch content and source journal. Recovery stays an explicit independent copy without inherited trust. A retains its original attached draft and running terminal. The test checks that `main` has unchanged HEAD and a clean status after the force removal. The separate main-to-linked draft-handoff test still runs on its original two-checkout shape.

| State | Capture |
|---|---|
| A's child preview, file and terminal | [EN dark 1440 × 900](./captures/en-dark-1440-feature-a.png) |
| B's selected checkout, own file and scoped older search | [FR light 1280 × 900](./captures/fr-light-1280-feature-b.png) |
| B's missing-checkout recovery | [FR light 390 × 844](./captures/fr-light-390-recovery.png) |

The pinned Pi Web [worktree menu](../2026-12-06/pi-web/workflows/disposable-worktree-lifecycle-worktree-menu.png) groups `main`, `feature/a` and `feature/b` under Files. AiHarness names the active checkout in the toolbar and groups branch conversation rows in its Sidebar; Files and the terminal remain separate native surfaces. The reference does not show the simultaneous child, source and PTY or the later recovery form. No combined mobile layout or physical-input qualification is implied.

## Verification

- The first [overlay](./receipts/overlay.log) failed because the trust response is a trust status DTO, not a Git description. The [corrected overlay](./receipts/identity.log) checks `operationTrusted` on that response and exact branch/project identity on the subsequent validation response. Both overlays used predecessor `27e023cf`.
- Frozen archive and pinned offline PlantUML: [build](./receipts/07203df5-build.log), [workspace/parity typecheck](./receipts/07203df5-typecheck.log), [combined journey](./receipts/07203df5-focused.log), [11 Core/HTTP owner cases](./receipts/07203df5-owners.log), [two search and Git HTTP controls](./receipts/07203df5-search-http.log), [three browser neighbors](./receipts/07203df5-neighbors.log) and [six unchanged history visuals](./receipts/07203df5-visual.log).
- The [whole dist comparison](./receipts/web-manifest-comparison.txt) retains 140 identical paths and hashes vs `27e023cf`; the [budget gate](./receipts/07203df5-budget.log) passes at the identical 184,318 / 184,320 B eager gzip. [Runner](./run.sh) and [checksums](./SHA256SUMS) bind these artifacts. No product or policy change.

QA-01 remains PARTIAL. The two linked feature branches close that fixture gap only. The journey is still within one Git project and uses existing separate panes rather than a unified tab model; complete settled-matrix and equivalent-state Pi Web qualification remain open.

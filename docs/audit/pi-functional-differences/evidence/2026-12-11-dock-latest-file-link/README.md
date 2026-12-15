# The latest distinct file link survives the pending desktop Files handoff

**Frozen test candidate:** `3d426efa49b353c4f04b5cd70d13bddb66801f17`; test image `sha256:04777535856ee19e33674e4d5a0d8bf7b635c5cb2356f99e1ef114ffe558f122`. VIS-05, VIS-09, VIS-10 and QA-01 remain PARTIAL. The [desktop loading handoff](../2026-12-11-dock-sidebar-pending/README.md) selected a file after loading; the intercepted `workspace-asset-load.spec.ts` case replaces line intents on the same path. Neither crossed a sidebar handoff with two distinct real file requests staged from the transcript. No product or golden changes; [all 140 emitted Web paths and SHA-256 digests](./receipts/web-manifest-comparison.txt) match `ad171fbd`.

## Verification

- In the existing native `e2e/terminal-lifecycle-live.spec.ts` desktop fixture, hold the Files JavaScript response, click `AGENTS.md#L1` and then `review.txt#L4` via two real saved transcript links, and verify both emitted intents in order. With the import still held, explicitly focus the draft and hide the Sidebar. Loading and Cancel move to the fallback column, the original xterm still displays its marker, and no content GET has been sent.
- Releasing the module opens `review.txt` without another click. There is no `AGENTS.md` tab or content request. The only content GET is for `review.txt`; the reader highlights line 4 and shows its exact text. Showing the Sidebar again retains the selected file, its line target and focused tab without a reread. The original conversation, draft and terminal survive the handoff and existing maximize/restore checks. No new run or terminal is started by the file links.
- The [retained-image probe](./receipts/probe.log) and [two frozen native PTY lifetimes](./receipts/3d426efa-native.log) pass. Frozen [build within unchanged budget](./receipts/3d426efa-build.log), [typecheck](./receipts/3d426efa-typecheck.exit), [nine selected Files asset cases](./receipts/3d426efa-assets.log), [67 owner checks](./receipts/3d426efa-owners.exit), [13 terminal controls](./receipts/3d426efa-controls.exit), and [eight no-update visual controls](./receipts/3d426efa-visual.exit) pass.
- The separate [conversation neighbor command](./receipts/3d426efa-models.log) remains **exit 1, four passes and one failure**: in FR/320, after the swipe and Return tap, `Revenir en bas` remained mounted (expected 0, received 1); the exact-tail assertion was not reached. [Pre-tap capture](./captures/fr-light-320-neighbor-pre-return.png). Both production assets and `e2e/conversation-live.spec.ts` are unchanged from `ad171fbd`; this does not establish a cause or waive the failure. No retry or all-green claim.

## Visual review

| Profile | Native progression | Findings |
| --- | --- | --- |
| EN/dark 1280 × 900 | [Pending in Sidebar](./captures/desktop-pending-files-dock.png) → [pending in stand-alone column](./captures/desktop-pending-files-sidebar-hidden.png) | Both transcript links remain readable above the unchanged draft, while the loading region moves and the independent dock persists. |
| EN/dark 1280 × 900 | [Loaded without Sidebar](./captures/desktop-loaded-files-sidebar-hidden.png) → [Sidebar restored](./captures/desktop-files-dock.png) | The second file alone is open, with line 4 highlighted in both compositions. Restoring the Sidebar relocates the tree, not the selected line or its reader. |
| FR/light 390 × 900 | [Separate ready-state control](./captures/fr-light-390-files-restored.png) | Phone Files and terminal remain stacked after restore. The two-link handoff is not exercised on this profile. |

Pinned Pi Web `0.21.0` [desktop dark](../2026-12-06/pi-web/captures/desktop-dark-files.png) and [phone light](../2026-12-06/pi-web/captures/mobile-light-files.png) show ready file previews with a dedicated reader, not concurrent pending intents over a real PTY. AiHarness retains independent file, view and process ownership. No matched runtime, short landscape, physical input or speech claim.

Build from the frozen archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-3d426efa PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [PTY config](./terminal-dock.config.ts), and [checksums](./SHA256SUMS).

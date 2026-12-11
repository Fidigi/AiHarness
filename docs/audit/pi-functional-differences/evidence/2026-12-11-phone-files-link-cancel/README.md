# Cancelling a pending phone file link retires its exact line intent

**Frozen test candidate:** `86da8959cb4c80911732ab1a82611fb3779c0ef6`; test image `sha256:e0a9665b44f0ab28017eeec40165b9b7fccff3224ef5bf79f4498f4024e0b42c`. VIS-05, VIS-09, VIS-10 and QA-01 remain PARTIAL. The [preceding cancellation](../2026-12-11-phone-files-cancel/README.md) opened an empty explorer. This test instead invokes a genuine transcript link with an exact line fragment. No product or golden changes; [all 140 emitted Web paths and SHA-256 digests](./receipts/web-manifest-comparison.txt) match `33bb0ef0`.

## Verification

- `e2e/terminal-lifecycle-live.spec.ts` seeds a saved assistant message through the emitted Server in the existing disposable PTY fixture. FR/light Chromium 390 × 900 taps the rendered `file:review.txt#L4` link. The test observes the raw `review.txt#L4` event while the Files JavaScript is held and the waiting boundary is mounted. No file read has started. The [initial overlay](./receipts/probe.log) failed because the test expected an already parsed `{path, line}` object; the link emits a string, and the mounted reader owns parsing. The frozen test asserts the exact string and leaves product behavior unchanged.
- **Annuler** dismisses Files while the module is held. A subsequent explicit tap refocuses the same draft; after the successful module response the pane remains closed and the address and focus remain unchanged. No content read, agent/command start, terminal input or new PTY, and both retained terminal markers still appear in the same xterm.
- Explicit reopen from the Files launcher shows only the explorer with `review.txt` selectable. There is still no `review.txt` tab or content GET: the cancelled line intent has not replayed into the fresh pane. Clicking the exact row then reads the file once; the existing ready-state rotation and maximize/restore checks still run.
- Frozen [build within unchanged budget](./receipts/86da8959-build.log), [typecheck](./receipts/86da8959-typecheck.exit), [two native PTY lifetimes](./receipts/86da8959-native.log), [nine selected Files asset cases](./receipts/86da8959-assets.log), [50 owner tests](./receipts/86da8959-owners.exit), [13 terminal controls](./receipts/86da8959-controls.exit), [five conversation neighbors](./receipts/86da8959-models.exit), and [eight no-update visual controls](./receipts/86da8959-visual.exit) passed. The separate asset suite covers held JS/CSS and retirement across settings/session/workspace transitions, not a live terminal.

## Visual review

| Profile | Native sequence | Finding |
| --- | --- | --- |
| FR/light 390 × 900 | [Link opening pending Files](./captures/phone-pending-files-dock.png) → [cancelled and draft refocused](./captures/phone-pending-files-cancelled.png) → [explicit reopen](./captures/phone-files-reopened-without-old-intent.png) → [selected and restored](./captures/files-restored.png) | The opening capture includes a transient tap highlight. Cancel reveals the original transcript link and draft above the same terminal. Reopen shows the file row but no reader; only the later explicit selection fills it. |
| EN/dark 1280 × 900 | [Separate desktop pending control](./captures/en-dark-1280-pending.png) | Files, editor, and terminal stay separate; the desktop case does not open from the transcript link or activate Cancel. |

Pinned Pi Web `0.21.0` [phone light](../2026-12-06/pi-web/captures/mobile-light-files.png) and [desktop dark](../2026-12-06/pi-web/captures/desktop-dark-files.png) provide ready layout references, not a matching late file intent over a native PTY. No physical input, speech, short pending landscape, or matched runtime parity is claimed.

Build from the frozen archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-86da8959 PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [PTY config](./terminal-dock.config.ts), and [checksums](./SHA256SUMS).

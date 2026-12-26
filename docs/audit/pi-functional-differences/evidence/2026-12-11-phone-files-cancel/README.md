# Cancel a pending phone Files import without interrupting the terminal

**Frozen test candidate:** `33bb0ef0eac2abecd2860de64cc5eade91b0a6e3`; test image `sha256:6fbad0f70e45115879d16573adeb02e72cb7456ba3aeef5927e0624177a2e7e9`. VIS-05, VIS-09, VIS-10 and QA-01 remain PARTIAL. The [previous phone dock case](../2026-12-11-phone-files-pending-dock/README.md) hit-tested Cancel but did not activate it. No production or golden changes; [all 140 emitted Web paths and SHA-256 digests](./receipts/web-manifest-comparison.txt) match `a2df9900`.

## Verification

- In the existing `e2e/terminal-lifecycle-live.spec.ts` journey with emitted Server, a disposable workspace and real PTY, a Chromium touch tap on **Annuler** dismisses pending Files before the held JavaScript response is released. The Files launcher reports collapsed. An explicit tap returns focus to the existing draft; this does not assert automatic focus restoration by Cancel.
- After the original module responds successfully and its body finishes, the waiting and ready regions are both absent, launcher remains collapsed, exact draft and focus persist, and address is unchanged. The same connected xterm still contains both existing markers. No new PTY, terminal input, `review.txt` content GET or agent/command start is observed across cancellation and response completion.
- A fresh tap on Files opens the ready panel. Selecting `review.txt` reads the exact source once; the existing rotation and maximize/restore checks then retain the file and terminal. The test verifies cancellation of the view, not cancellation of the HTTP fetch or every possible late import schedule.
- The [retained-image probe](./receipts/probe.log) passed. Frozen [build within unchanged budget](./receipts/33bb0ef0-build.log), [typecheck](./receipts/33bb0ef0-typecheck.exit), [two native PTY lifetimes](./receipts/33bb0ef0-native.log), [six optional Files cases](./receipts/33bb0ef0-assets.log), [50 owner tests](./receipts/33bb0ef0-owners.exit), [13 terminal controls](./receipts/33bb0ef0-controls.exit), [five conversation neighbors](./receipts/33bb0ef0-models.exit), and [eight no-update visual controls](./receipts/33bb0ef0-visual.exit) passed. The optional Files lane covers Cancel on delayed JS and CSS without a live PTY; it is separate from the native combined case. No failed test command in this lot; the preceding geometry and build failures remain in their original evidence.

## Visual review

| Profile | Native captures | Finding |
| --- | --- | --- |
| FR/light 390 × 900 | [Pending](./captures/phone-pending-files-dock.png) → [cancelled and response finished](./captures/phone-pending-files-cancelled.png) → [reader after explicit reopen and restore](./captures/files-restored.png) | Cancel removes the loading panel, not the dock. The refocused draft comes back into view without new terminal output; the subsequently selected file and compact dock remain separate. |
| EN/dark 1280 × 900 | [Separate desktop pending control](./captures/en-dark-1280-pending.png) | The editor remains focused above the dock and Cancel remains in the right-hand loading region after the Sidebar handoff. This neighbor does not activate Cancel. |

Pinned Pi Web `0.21.0` [phone light](../2026-12-06/pi-web/captures/mobile-light-files.png) and [desktop dark](../2026-12-06/pi-web/captures/desktop-dark-files.png) show a compact ready file preview, not cancellation of a held asset transfer over a live PTY. No EN phone cancellation, physical touch, speech, or matched Pi runtime parity claim.

Freeze with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-33bb0ef0 PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [PTY config](./terminal-dock.config.ts) and [checksums](./SHA256SUMS).

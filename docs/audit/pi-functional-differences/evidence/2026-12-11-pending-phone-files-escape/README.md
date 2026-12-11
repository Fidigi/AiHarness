# Escape closes pending phone Files without stopping the model or terminal

**Frozen test candidate:** `ad171fbdb73e63c68bc4b10f7be4ee5a7ccb0583`; test image `sha256:ab062ac8bae4def53c942df0e85c27b583dde7837c0732d350b91dea5c8075d0`. VIS-05, VIS-09, VIS-10 and QA-01 remain PARTIAL. The [pending phone cancellation](../2026-12-11-phone-files-link-cancel/README.md) used the Cancel button without a live model; the [native zoom case](../2026-12-10-files-zoom-focus/README.md) used Escape with ready Files. No product or golden changes. [All 140 emitted Web paths and SHA-256 digests](./receipts/web-manifest-comparison.txt) match `86da8959`.

## Verification

- `e2e/conversation-live.spec.ts` extends the existing FR/light 320 × 640 and EN/dark 390 × 844 phone journeys with emitted Server, held loopback model and real PTY in a disposable workspace. Open Files while its actual JavaScript response is held, focus the pending panel's Cancel button explicitly and press Escape with the browser keyboard. The native app closes the pane before release and returns focus to the collapsed Files launcher. The same address, exact draft, streaming run ID and connected xterm survive; no browser run/command write occurs in this step.
- The test releases the held request in cleanup and continues the existing queue and targeted Stop journey. The only model Stop is the later explicit button activation; it stops the original model and leaves the original PTY running. This is Escape priority and owned focus evidence, not proof of Tab discovery, physical keyboard behavior, speech, or arbitrary late asset schedules.
- The [retained-image probe](./receipts/probe.log) passes both phones. Frozen [build within unchanged budget](./receipts/ad171fbd-build.log), [typecheck](./receipts/ad171fbd-typecheck.exit), [five conversations](./receipts/ad171fbd-models.log), [two native PTY lifetimes](./receipts/ad171fbd-native.exit), [nine selected Files asset cases](./receipts/ad171fbd-assets.exit), [67 owner checks including the Escape stack](./receipts/ad171fbd-owners.log), [13 terminal controls](./receipts/ad171fbd-controls.exit) and [eight no-update visual controls](./receipts/ad171fbd-visual.exit) passed. There are no failed test commands in this lot; the separate [44 px target blocker](../2026-12-11-pending-files-targets/README.md) is not resolved.

## Visual review

| Profile | Native captures | Finding |
| --- | --- | --- |
| FR/light 320 × 640 | [Pending](./captures/fr-light-320-escape.png) → [dismissed](./captures/fr-light-320-escaped.png) | Loading stays above the dock. Escape exposes the exact draft; the ring and hint identify Files, not Stop. |
| EN/dark 390 × 844 | [Pending](./captures/en-dark-390-escape.png) → [dismissed](./captures/en-dark-390-escaped.png) | The same terminal and Stop remain visible; only the loading panel closes. The restored draft is not refocused. |
| Desktop controls | [FR/light 1060](./captures/fr-light-1060-desktop.png), [EN/dark 1440](./captures/en-dark-1440-desktop.png) | Ready source and the queued follow-up remain separate above the dock. These controls do not exercise Escape during loading. |

Pinned Pi Web `0.21.0` [phone light](../2026-12-06/pi-web/captures/mobile-light-files.png), [phone dark](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-files.png), [desktop light](../2026-12-06/pi-web/captures/desktop-light-files.png) and [desktop dark](../2026-12-06/pi-web/captures/desktop-dark-files.png) show an established preview and dedicated file chrome, not the held load and concurrent native Stop/PTY state. No matched runtime parity is claimed.

Build from the frozen archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-ad171fbd PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [conversation config](./settled.config.ts), and [checksums](./SHA256SUMS).

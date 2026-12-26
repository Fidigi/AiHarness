# Short landscape pending Files still overlaps the live terminal

**Retained candidate:** `33bb0ef0eac2abecd2860de64cc5eade91b0a6e3` (`sha256:6fbad0f70e45115879d16573adeb02e72cb7456ba3aeef5927e0624177a2e7e9`). VIS-05, VIS-09, VIS-10 and QA-01 remain PARTIAL. The [ready short landscape](../2026-12-10-dock-landscape/README.md) and [pending portrait cancellation](../2026-12-11-phone-files-cancel/README.md) are previously qualified, separate states.

A native test overlay on the retained image holds the Files JS with an original real PTY running in a disposable checkout, then rotates FR/light from 390 × 900 to 844 × 390. The first non-overlap assertion fails: the dock extends to x=844 and the pending panel starts at x=284. The [capture](./captures/fr-light-844-before.png) shows the terminal still partially visible, but the loading panel covers the right side of the dock header and output. Later assertions were not reached. The [exit 1 receipt](./receipts/red.log) also records the outstanding response wait ending after the assertion; the wait was moved after successful interaction checks in the next attempt.

| Frozen attempt | Selector change | Eager gzip / 184,320 B cap |
| --- | --- | ---: |
| `89d839f6` | Include the loading state in the matching child selectors using `:where` | [184,322](./receipts/89d839f6-build.log) |
| `0ef17256` | Include the loading state while preserving prior specificity using `:is` | [184,327](./receipts/0ef17256-build.log) |
| `77e3ecee` | Share a parent condition for the two landscape pane rules | [184,329](./receipts/77e3ecee-build.log) |

All three `make build-test` commands exit 2 before browser validation or typecheck. `10ae43f5` restores source and test bytes (`git diff --exit-code c6e629e3 -- packages e2e`). No after screenshot, budget exception, terminal policy or process change. Pinned Pi Web `0.21.0` [phone light](../2026-12-06/pi-web/captures/mobile-light-files.png) and [desktop dark](../2026-12-06/pi-web/captures/desktop-dark-files.png) show the ready file preview, not a held asset transfer over a live PTY in short landscape; the FR snapshot is a negative geometry witness only.

Reproduce the red by copying `e2e/terminal-lifecycle-live.spec.ts` from `89d839f6` and the [PTY config](./terminal-dock.config.ts) into `33bb0ef0` and selecting `native PTY lifetime fr`, one worker, zero retries. Build the failed candidates from their archives with verified offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-<commit> PLANTUML_OFFLINE=1`. [Checksums](./SHA256SUMS).

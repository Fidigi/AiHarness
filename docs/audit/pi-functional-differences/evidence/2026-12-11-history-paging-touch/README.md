# Full touch target for earlier history — 2026-12-11

**Frozen candidate:** `f15f01421a0916aeb32bebb618ee8569bef7ae6d`, repository test image `sha256:3fd1974357718738b5c63c4a857bf1ad5c6b65caf989447e452e5c96f1c64ff5`. VIS-04, VIS-09 and QA-01 remain PARTIAL. The native **Load earlier messages** button joins the coarse-pointer minimum of 44 × 44 CSS px. Fine pointers retain the 36 px height. This is CSS only: the existing 80-message `before` request, reading anchor, no-change behavior for the draft, and loading/disable logic remain the same. The separate inline omitted-history control does not receive a new target size in this lot.

## Candidate-bound verification

- The [first probe](./receipts/red.exit) waited for a tail position that the fixture did not establish. The final test uses the reader's own scroll gesture and the actual `/messages` path. The [baseline `b51761b4`](./receipts/red-final.exit) now isolates the 36 px target on both phones; both desktops pass. The [four candidate cases](./receipts/f15f0142-display.exit) verify the full button is in view, then tap 2 px inside the new lower edge on touch profiles or press Enter on desktop. Exactly one GET for the displayed journal goes before its first loaded message; the Earlier control disappears once the remainder is loaded, while the conversation address and exact draft are unchanged. No model or shell command is dispatched.
- Frozen build/typecheck and [eight source checks](./receipts/f15f0142-owners.exit) pass. The [first frozen build](./receipts/6df5fa41-build.exit) exceeded the unchanged eager cap by 2 B (184,322 against 184,320). Sharing the existing disabled selector keeps the accepted candidate inside the cap. The [six no-update paginated history captures](./receipts/f15f0142-visual.exit) retain the anchor geometry and mounted-row checks; [16 metadata/command neighbors](./receipts/f15f0142-neighbors.exit) also pass without replacing references. Three [native loopback neighbors](./receipts/f15f0142-native.exit) separately check cold anchors, source preservation and late `before`/`around` retirement. The phone gesture is touch emulation, not physical-device or AT qualification.

## Visual review

| Profile | Before → after | Observed composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | The complete label still fits on one line. The first loaded entry moves down 8 px; the checkout and editor retain their positions. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | A larger neutral pill remains centered, separate from the toolbar, first request and bottom return control. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | Exact decoded match. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | Same dimensions and composition; 28 pixels differ at the right edge of the button. |

See the [decoded comparison](./receipts/decoded-comparison.txt). Pinned Pi Web `0.21.0` has a quieter metadata footer and denser shell in its [mobile light](../2026-12-06/pi-web/captures/mobile-light-history.png), [mobile dark](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) and [desktop light](../2026-12-06/pi-web/captures/desktop-light-history.png) references; none shows an equivalent explicit bounded page control. AiHarness retains that native affordance rather than hiding it behind map navigation. This is not a full mobile-reader or whole-product QA-01 pass.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-f15f0142 PLANTUML_OFFLINE=1` and `make typecheck`. Copy [the browser config](./notice-touch.config.ts) and [native config](./settled.config.ts) to `e2e/` inside disposable containers. See [validation commands](./run.sh) and [checksums](./SHA256SUMS).

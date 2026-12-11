# Keep Information open when a replaced Context read fails

**Scope:** VIS-02, VIS-09, VIS-10 and QA-01 remain PARTIAL. Test-only candidate `6177fefc9d82ae808816c84ff5f1b2a12e78449c`. No product, golden or notice-policy change.

The [owned refusal case](../2026-12-11-context-refusal/README.md) covered a 503 for the still-current Context panel, including explicit reopen. The extended [browser test](../../../../../e2e/keyboard-responsive.spec.ts) gates a later capabilities GET, replaces the visible pending Context panel with native Information, and verifies the latter's exact session export address before releasing the held response. After the intercepted HTTP 503 is finished, Information still presents the same address; the retired error does not render a notice and Context remains closed. The same unsent draft and route survive, with one GET for Information and no additional read or run/command POST caused by the retired response. The export link is inspected, not activated.

`ChatView.openTop` owns both entries and compares the top-panel request ticket and interaction address before accepting a Context response. This verifies replacement on the same address with a late failure, not every request interleaving, cross-checkout failure, transport cancellation, or screen-reader announcement. The emitted-Server neighbors do not simulate this 503; they prove the independent prompt provenance and Family behavior on genuine Web/Server assets.

| Profile | Information after the refused request finished |
| --- | --- |
| FR/light 320 × 640 | [PNG](./captures/fr-320-light.png) |
| EN/dark 390 × 844 | [PNG](./captures/en-390-dark.png) |
| EN/light 1440 × 900 | [PNG](./captures/en-1440-light.png) |
| FR/dark 1440 × 900 | [PNG](./captures/fr-1440-dark.png) |

Pinned Pi Web `0.21.0` (`2ca2638e95d3381ae7f4a6404a63b09f031be2f3`) shows separate System/Tools controls on [light desktop](../2026-12-06/pi-web/captures/desktop-light-history.png) and [dark desktop](../2026-12-06/pi-web/captures/desktop-dark-history.png) and a compact menu on [light phone](../2026-12-06/pi-web/captures/mobile-light-history.png) and [dark phone](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png). None matches the held-response transition. The captures compare placement only; AiHarness retains its exclusive top panel and native Information owner.

## Replay

Freeze by `git archive` and `tar --touch`, copy pinned `build-inputs/plantuml.jar`, and run `make build-test IMAGE_TEST=ai-harness:v013-6177fefc PLANTUML_OFFLINE=1`. The [runner](./run.sh) uses the [display](./written-files.config.ts), [preset](./context-chat.config.ts) and [native](./settled.config.ts) configs with one worker and zero retries. The [first retained-image probe](./receipts/probe.log) overlaid [earlier assertions](./initial-probe.patch) on `25ce2794`; it compared the aggregate ID cell with the literal ID, but the cell also contains the localized Copy control. It failed before observing the late response, not on product behavior. The final oracle checks the native Information export link's exact `href`; the FR/320 capture does not show the link without panel scrolling, and this test does not qualify its geometry.

Frozen image `sha256:9af7659f55d7644974e5bbcff661e5ff7b4f4c6d7081a946dc8a8ca4de291913`: [build](./receipts/6177fefc-build.exit), [typecheck](./receipts/6177fefc-typecheck.exit), [four browser profiles](./receipts/6177fefc-display.exit), [nine responsive neighbors](./receipts/6177fefc-neighbors.exit), [two emitted-Server neighbors](./receipts/6177fefc-native.exit), [27 owner checks](./receipts/6177fefc-owners.exit) and [14 no-update visuals](./receipts/6177fefc-visual.exit) passed. The preset neighbor first [exited 139 without output](./receipts/6177fefc-details.exit); an isolated [same-image replay](./receipts/6177fefc-details-replay.exit) passed the one case. All [140 Web paths and SHA-256 digests](./receipts/web-manifest-comparison.txt) equal `25ce2794`. [Checksums](./SHA256SUMS).

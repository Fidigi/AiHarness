# Full touch target for an omitted history window — 2026-12-11

**Frozen candidate:** `586723356dd3d30ec640e6e8904a1b157977e6a0`, repository test image `sha256:ed8ac6f5ac914a20a586826f8d22e1a947f74b03e7cc7591e688f900e85583e8`. VIS-04, VIS-09 and QA-01 remain PARTIAL. The inline **Load omitted messages** button joins the coarse-pointer minimum of 44 × 44 CSS px. Fine pointers retain the 36 px height. This is separate from the [Earlier button](../2026-12-11-history-paging-touch/README.md), which keeps its touch target. No change to anchor matching, window size, dispatch, or journal ownership.

## Candidate-bound verification

- The [settled baseline](./receipts/baseline-settled.exit) on `f15f0142` measures 43.1875 CSS px on both phone profiles and passes both desktop profiles. The [four candidate cases](./receipts/58672335-display.exit) open an actual gap between materialized windows, wait for the control to be in view and check both phone dimensions. A touch 2 px inside the lower edge or desktop Enter issues one `before` GET for message 321; the prior message 320 materializes. The anchor stays within 3 px of its previous position; the hash and exact draft are unchanged and nothing is sent to a model or command. Reduced motion in this fixture isolates the hit target from an in-progress smooth scroll. It is not a physical touch or mobile AT test.
- Frozen build/typecheck and [eight source checks](./receipts/58672335-owners.exit) pass. The [first build](./receipts/32b83edd-build.exit) exceeded the unchanged eager budget by two bytes; the accepted CSS groups the history selectors before the existing coarse override. The [intermediate display](./receipts/147f3e77-display.exit) missed the FR touch while using raw coordinates after animated scrolling; the settled locator tap passes on the same emitted CSS and in the final archive. The initial and strengthened red probes and preflight are retained separately.
- [Six paginated visuals](./receipts/58672335-visual-replay.exit) and [16 metadata/command neighbors](./receipts/58672335-neighbors.exit) pass without changing references. The initial paginated runs retained a [Chromium target crash](./receipts/147f3e77-visual.exit) and [two worker SIGSEGVs](./receipts/58672335-visual.exit). The first [sibling invocation](./receipts/58672335-sibling.exit) exited 134 (`double free or corruption (out)`); its [same-image replay](./receipts/58672335-sibling-replay.exit) passes the four Earlier profiles and the existing 160→240 loaded count/anchor check. Three [native loopback neighbors](./receipts/58672335-native.exit) separately cover cold anchors, source preservation and late `before`/`around` retirement.

## Visual review

| Profile | Before → after | Observed composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | The explanation and button each keep two lines, side by side between the saved reply and the later request. The draft stays outside the reading area. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | The same two-column gap label and action remain readable; no additional row or permanent chrome is added. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | Gap composition unchanged; 18 decoded pixels differ in Sidebar, not in the gap row. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | Exact decoded match. |

See the [decoded comparison](./receipts/decoded-comparison.txt). Pinned Pi Web `0.21.0` has quieter message footers and tighter chrome in its [mobile light](../2026-12-06/pi-web/captures/mobile-light-history.png) and [desktop dark](../2026-12-06/pi-web/captures/desktop-dark-history.png) history captures; neither shows this bounded gap state. AiHarness retains an explicit inline read affordance alongside its separate map. This does not qualify whole-product QA-01.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-58672335 PLANTUML_OFFLINE=1` and `make typecheck`. Copy [the browser config](./notice-touch.config.ts), [the sibling config](./gap-sibling.config.ts) and [the native config](./settled.config.ts) to `e2e/` inside disposable containers. See [validation commands](./run.sh) and [checksums](./SHA256SUMS).

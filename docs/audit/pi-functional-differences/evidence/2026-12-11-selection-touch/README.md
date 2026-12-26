# Keep both quote actions touch-sized — 2026-12-11

**Frozen candidate:** `b51761b40f1f385dcc563d53055e1b51fbfe687b`, repository test image `sha256:ef95b02433882bfb931c5c26cb471c5d6737e5519b92c18ac17131cbc7cf9f2b`. VIS-04, VIS-09, VIS-10 and QA-01 remain PARTIAL. The native selection toolbar gives both named buttons a minimum 44 × 44 CSS px on coarse pointers in its lazy stylesheet. The existing measurement observes the new height. There is no new toolbar owner, route, quote action or selection lifetime.

## Candidate-bound verification

- The [baseline test](./receipts/red.exit) measures 26.1875 CSS px high at FR 320 and EN 390; both fine-pointer desktop cases pass. The [four candidate cases](./receipts/b51761b4-display.exit) verify both phone target dimensions and full viewport intersection. The toolbar still moves from above to below the same selected text without losing focus, leaving an 8 px gap. The test taps 2 px inside the lower edge of the first button on both phones; the existing draft receives the exact `Été` or `Now` quotation, focus returns to the composer and the conversation address is unchanged. No model or shell command is sent. The range is created using the existing browser handler, not by simulating a physical long press.
- Frozen [build](./receipts/b51761b4-build.exit) and [typecheck](./receipts/b51761b4-typecheck.exit) retain the existing limits. [19 source cases](./receipts/b51761b4-owners.exit) and [four browser neighbors](./receipts/b51761b4-neighbors.exit) cover history/Markdown, same/new conversation quotes, anchored scrolling and scoped axe. [16 visual cases](./receipts/b51761b4-visual.exit) pass without changing references. [Five native reading neighbors](./receipts/b51761b4-native.exit) exercise rich reading and exact selection lifetime through loopback model turns. These neighbors do not constitute mobile AT or physical touch evidence.

## Visual review

| Profile | Before → after | Observed composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | Two labels still fit across one row; no clipping or change to the selected word or conversation title. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | The taller focus outline remains distinct from New chat; Back to bottom and draft stay unchanged. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | Fine-pointer composition remains an exact decoded match. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | Exact decoded match including the localized actions. |

The [decoded bounds](./receipts/decoded-comparison.txt) confine the differences to the resized toolbar and shadow. The bar is about 18 px taller on the phone and obscures more of the next paragraph while active; it still does not cover the selected text, header or editor in these fixtures. Pinned Pi Web `0.21.0` has quieter inline message utilities in its [mobile light](../2026-12-06/pi-web/captures/mobile-light-history.png), [mobile dark](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) and [desktop light](../2026-12-06/pi-web/captures/desktop-light-history.png) history captures, but no matching active quote toolbar. Adjacent-text overlap and shorter combined viewport states are not resolved; neither visual equivalence nor whole-product QA-01 is claimed.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-b51761b4 PLANTUML_OFFLINE=1` and `make typecheck`. Copy [the browser config](./notice-touch.config.ts) and [native config](./settled.config.ts) to `e2e/` inside disposable containers. See [validation commands](./run.sh) and [checksums](./SHA256SUMS).

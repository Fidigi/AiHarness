# Keep selection actions inside the reading column — 2026-12-11

**Frozen candidate:** `633443c6503d04775f5691e39f7cce98ea6d4a0e`, repository test image `sha256:bcc39f6c9e80947ba6d1b3e01a4e55c212b63e82278cc11d43f7f8ce49f77ed0`. VIS-04, VIS-09 and QA-01 remain PARTIAL. The lazy `SelectionActions` owner now measures the rendered toolbar and clamps the horizontal position to the reading column when it can contain both actions. It uses viewport edges if a split leaves less room. It observes toolbar width alongside the existing coalesced scroll and layout signals. Vertical placement, selection ownership, quote actions and settings are unchanged.

## Candidate-bound verification

- The [baseline `f937d1b7`](./receipts/red.exit) overflows left: the toolbar starts at x=−75.39 CSS px in FR 320, x=−45.09 in EN 390 and x=348.61 in FR desktop (column starts at x=350); EN desktop passes. The [candidate](./receipts/633443c6-display.exit) keeps the entire toolbar in the column and viewport in all four cases. Browser selection is supplied through a DOM range and the existing mouse-up handler; the phone action is then tapped 2 px inside the named target, and desktop uses Enter. The exact `Été` or `Now` quote is appended to the existing draft, the composer regains focus and the original conversation address remains. No model or command is dispatched. This covers reachability of the already-displayed toolbar, not native mobile text selection.
- Frozen [build](./receipts/633443c6-build.exit) and [typecheck](./receipts/633443c6-typecheck.exit) pass with unchanged limits. [19 source checks](./receipts/633443c6-owners.exit) cover history and Markdown projection; [two intercepted neighbors](./receipts/633443c6-neighbors.exit) cover local and new-chat quoting and formatted messages. The [16 message-metadata and agent-controls profiles](./receipts/633443c6-visual.exit) pass with no snapshot updates. [Five native reading cases](./receipts/633443c6-native.exit) exercise historical selection and its focused action during real loopback output, plus the four rich-reader profiles. They do not measure physical touch or mobile AT.

## Visual review

| Profile | Before → after | Observed composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | The clipped “ici” becomes “Demander ici”; both actions are readable above the same highlighted word. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | Both labels fit; the right edge of the toolbar still leaves room for the rest of the reply and the draft stays at the bottom. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | The short labels already fit; exact decoded match. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | The longer toolbar moves into the transcript frame; the reading and composer density are unchanged. |

See the [decoded comparison](./receipts/decoded-comparison.txt). Pinned Pi Web `0.21.0` has a quieter unselected reply hierarchy in its [mobile light](../2026-12-06/pi-web/captures/mobile-light-history.png), [mobile dark](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) and [desktop light](../2026-12-06/pi-web/captures/desktop-light-history.png) history captures; they do not have a matching active quote toolbar. AiHarness retains two explicit, temporary actions, with no permanent chrome added. The toolbar can still overlap earlier content vertically. The opposite edge, split narrower than the toolbar, physical text selection and whole-product qualification are not established by this slice.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-633443c6 PLANTUML_OFFLINE=1` and `make typecheck`. Copy [the browser config](./notice-touch.config.ts) and [native config](./settled.config.ts) to `e2e/` inside disposable containers. See [validation commands](./run.sh) and [checksums](./SHA256SUMS).

# Keep the retry attempt count together — 2026-12-11

**Frozen candidate:** `789c7bd69cc5fe0220835e087fab35a657f1cd01`, repository test image `sha256:564f1cf895399ed70d85f864c9166b8be2cac33e8f92428699f630eaf7edc020`. VIS-09, VIS-10 and QA-01 remain PARTIAL. The native main-chat retry banner keeps the translated attempt count on one line while the existing diagnostic scrollport wraps. Only the count's whitespace rule changes. The single live-region owner, literal diagnostic, retry policy and direct Stop are unchanged.

## Candidate-bound verification

- On [baseline `cc4a9dfd`](./receipts/red.exit), the count wraps to two lines in French and three in English, on both phone and desktop. The same [four candidate profiles](./receipts/789c7bd6-display.exit) verify the localized count using actual text rectangles, keep the banner under 96 CSS px and reach the exact last diagnostic line using Tab and End. The Stop target stays hit-testable, the header does not grow, and after the retry clears the normal translated phase returns with the same draft. No second run or Stop is sent. The fifth responsive case covers the neighboring short-landscape editor, not retries in short landscape.
- Frozen [build](./receipts/789c7bd6-build.exit) and [typecheck](./receipts/789c7bd6-typecheck.exit) pass under the unchanged budget. Nine [provider-turn/composer source checks](./receipts/789c7bd6-owners.exit), two [intercepted browser neighbors](./receipts/789c7bd6-neighbors.exit), eight [agent-controls profiles without snapshot updates](./receipts/789c7bd6-visual.exit) and two [native loopback retry cases](./receipts/789c7bd6-native.exit) pass. Loopback checks verify native reconnect and exactly one successful reply under the existing retry defaults, separately from the intercepted long diagnostic.

## Visual review

| Profile | Before → after | Observed composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | “Tentative 2 sur 3” stays together. The diagnostic uses a narrower column and still wraps rather than clipping horizontally. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | “Retry 2 of 3” is readable at a glance instead of breaking into three fragments. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | The count and detail start on the same baseline; no movement of Stop, the transcript or editor. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | The wider localized count remains distinct from the diagnostic, within the same banner height. |

The [decoded differences](./receipts/decoded-comparison.txt) stay inside the warning band. Pinned Pi Web `0.21.0` has quieter chrome in its [desktop-light history](../2026-12-06/pi-web/captures/desktop-light-history.png) and [mobile-dark history](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) captures, without an equivalent active retry warning. AiHarness retains the explicit count and scrollable diagnostic, at the cost of fewer diagnostic words per line. This does not qualify retry in an extremely narrow split or reduced visual viewport, physical devices, AT announcements or whole-product QA-01.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-789c7bd6 PLANTUML_OFFLINE=1` and `make typecheck`. Copy [the browser config](./notice-touch.config.ts) and [native config](./settled.config.ts) to `e2e/` inside disposable containers. See [validation commands](./run.sh) and [checksums](./SHA256SUMS).

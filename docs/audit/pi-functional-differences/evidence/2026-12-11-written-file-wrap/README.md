# Keep unbroken written-file paths inside the transcript — 2026-12-11

**Frozen candidate:** `f937d1b7ca02a5be877236de799affee598bcd32`, repository test image `sha256:15793321d0d42cba8bd4e1e3bf9b11bfc4a66ef28a70d9480e26076e7b0acfed`. VIS-04, VIS-09 and QA-01 remain PARTIAL. The native written-file button uses `overflow-wrap: anywhere` in the existing lazy `process-block.css`. Only display changes: the path string, accessible name, button action, exact reader scope and 44 × 44 CSS px coarse targets are unchanged. Displaying a path grants no read, mutation or execution authority.

## Candidate-bound verification

- The [previous lot](../2026-12-11-written-file-touch/README.md) qualified short and hyphenated paths. The same browser fixture now pairs `index.ts` with an 85-character basename without spaces or hyphens. On the [baseline `cbb3e847`](./receipts/red.exit), the long buttons on both phone profiles meet the target size but their labels overflow (`scrollWidth > clientWidth`); both desktop cases pass. The [four candidate cases](./receipts/f937d1b7-display.exit) pass. Phone labels fit within the buttons and the written-file row stays inside the page without horizontal overflow. A tap 2 px inside the long button loads matching source, as does Enter on desktop. The conversation address and exact draft are unchanged; no model or command is dispatched.
- Frozen [build](./receipts/f937d1b7-build.exit) and [typecheck](./receipts/f937d1b7-typecheck.exit) pass with unchanged limits. [15 source/HTTP checks](./receipts/f937d1b7-owners.exit) cover process-turn projection, file intents and authenticated file reads. Two [intercepted neighbors](./receipts/f937d1b7-neighbors.exit) cover formatted transcript and file navigation. All [16 metadata and agent-controls checks](./receipts/f937d1b7-visual.exit) pass without updating goldens. The [first native reader run](./receipts/f937d1b7-native.exit) loses the EN/light desktop worker to SIGSEGV; the other three pass. The [same-image native replay](./receipts/f937d1b7-native-replay.exit) passes all four real-Server profiles with disposable workspaces. This is neighboring reader evidence, not proof of the new gesture on a physical device.

## Visual review

| Profile | Before → after | Observed composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | The path ran off the right edge. It now fits on three lines with the suffix visible, below the reply and the distinct short button. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | The full path fits on two lines in the 44 px button; the editor remains separate. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | Both names remain on one line beneath the reply; exact decoded match. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | Same inline buttons and localized label; exact decoded match. |

See the [decoded comparison](./receipts/decoded-comparison.txt). Pinned Pi Web `0.21.0` uses quieter inline file references in its [mobile light](../2026-12-06/pi-web/captures/mobile-light-history.png), [mobile dark](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) and [desktop light](../2026-12-06/pi-web/captures/desktop-light-history.png) history captures. They do not show a matching written-file list or long unbroken path. AiHarness keeps its distinct process disclosure and target below the answer; the FR phone uses one extra line-sized increment of vertical space rather than hiding the filename suffix. This slice does not change raw tool-output links or qualify mobile AT, physical touch, or the whole QA-01 matrix.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-f937d1b7 PLANTUML_OFFLINE=1` and `make typecheck`. Copy [the browser config](./written-files.config.ts) and [the native reader config](./reader-controls.config.ts) to `e2e/` inside disposable containers. See [validation commands](./run.sh) and [checksums](./SHA256SUMS).

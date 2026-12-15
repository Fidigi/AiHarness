# Reachable written-file paths in the main transcript — 2026-12-11

**Frozen candidate:** `cbb3e8472d3189b57e785aa05f889676a8da68e5`, repository test image `sha256:e8e98c5ae2a538d05c65ab8a9d8c3110767d2c7ab44dd25dc2fd41b28f387ae4`. VIS-04, VIS-09, VIS-10 and QA-01 remain PARTIAL. The lazy `process-block.css` applies the existing 44 × 44 CSS px coarse-pointer rule to the transcript's written-file buttons. The existing relative-path callback, lazy reader, exact file/cwd validation and draft owner are unchanged. Displaying a path grants no read, mutation or execution authority.

## Candidate-bound verification

- The [first baseline probe](./receipts/red.exit) uses only a long path; its three wrapped lines already meet the height at 320 px, while 390 px yields 40 px. The [final baseline](./receipts/red-final.exit), on `274dc108`, also includes the short `index.ts` sibling: both phone profiles report 25 px high. The [four candidate cases](./receipts/cbb3e847-display.exit) pass. Phone controls are fully in the viewport at 44 × 44 or larger. The long name wraps without clipping and an edge tap opens its matching source text, not the neighboring path. Keyboard activation does the same on both desktops. No conversation address changes, unsent characters are lost, or model/command requests are sent.
- Frozen build/typecheck pass with unchanged limits. [15 source/HTTP cases](./receipts/cbb3e847-owners.exit) cover process-turn projection, file intents and authenticated file reads. Two [intercepted browser neighbors](./receipts/cbb3e847-neighbors.exit) cover formatted transcript and file navigation. All [16 metadata and agent-controls checks](./receipts/cbb3e847-visual.exit) pass without updating goldens. The first [native reader attempt](./receipts/cbb3e847-native.exit) exits 134 (`double free or corruption (out)`); the [same-image replay](./receipts/cbb3e847-native-replay.exit) passes all four EN/FR light/dark real-Server file preview profiles in disposable workspaces. That replay qualifies the neighboring reader, not the new path gesture on a physical device.

## Visual review

| Profile | Before → after | Observed composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | The short button grows by 19 px. The long label stays readable on three lines; the reply and editor stay in place. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | The short and wrapped controls are distinct; the latter grows by 4 px and keeps its two lines. The composer remains separate. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | Both paths stay inline below the reply; exact decoded match. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | Exact decoded match, including the translated heading. |

See the [decoded comparison](./receipts/decoded-comparison.txt). Pinned Pi Web `0.21.0` shows file references as quieter inline links in its [mobile-dark history](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) and [desktop-light history](../2026-12-06/pi-web/captures/desktop-light-history.png). Those captures have no comparable list derived from saved tool calls. AiHarness keeps this list separate from the answer and process disclosure, trading 19–23 px of extra phone height for independent targets. Extremely long unbroken paths, selections over an adjacent process disclosure, raw output links, mobile AT and physical touch remain outside this slice.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-cbb3e847 PLANTUML_OFFLINE=1` and `make typecheck`. Copy [the browser config](./written-files.config.ts) and [the native reader config](./reader-controls.config.ts) to `e2e/` inside disposable containers. See [validation commands](./run.sh) and [checksums](./SHA256SUMS). This does not qualify whole-product QA-01.

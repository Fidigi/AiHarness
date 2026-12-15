# Keep the child Close hint off its button beside wide Files

VIS-10 remains **PARTIAL**. Candidate `d36c905764379ad9c2c4fd81679139a6d968e79b` ([Docker image](./receipts/d36c9057-image.txt)) anchors Close to the start of the existing child header when the ordinary Files reader is open at desktop widths of at least 1,200 px. The lazy CSS moves only the button, not its name, focus, route or interaction owner. The shared tooltip implementation, dismissibility, pointer hover and focus rules are unchanged.

The [baseline diagnostic](./geometry.patch) on `7de83b17` finds the actual FR hit-test target: `.icon-control-hint` begins at **42.390625 CSS px**, which is also the center of the focused 36 px Close button after the history arrives. EN's button center is higher, so the icon still receives its center hit, but the hint overlaps the lower part of the button. The [final test-only overlay](./baseline.patch) fails the stricter no-overlap oracle in both profiles ([baseline log](./receipts/baseline.log)). The alternative [shared ResizeObserver build](./receipts/a58c4ad2-build.log) failed at 184,345 B eager gzip and was removed before browser testing.

In the frozen emitted Server/Web candidate, the translated hint is visible and outside the focused Close rectangle, and the button's center hits the owned control. The original Escape check still returns focus to Family, not the hint, with the exact parent draft, source tab, route and same mounted PTY. The genuine saved response comes from one child read scoped to the exact cwd and parent. No rerun or mutation except the PTY resize is introduced. This is a geometry and keyboard result; it does not claim a pointer activation of Close, Details hit-testing, a global hint-layout fix, OS contrast or screen-reader speech.

| Chromium profile | Before, overlapping hint | Candidate |
| --- | --- | --- |
| FR/light 1280×900, standard Files and PTY | [PNG](./before/fr-light-1280.png) | [PNG](./captures/fr-light-1280.png) |
| EN/dark 1440×900, standard Files and PTY | [PNG](./before/en-dark-1440.png) | [PNG](./captures/en-dark-1440.png) |
| Phone controls, child and PTY without Files | — | [FR/light 320](./captures/fr-light-320-control.png), [EN/dark 390](./captures/en-dark-390-control.png) |

Review: both wide Close controls retain a visible focus ring with the hint below; the child answer, exact source and parent draft stay separate. The phone controls retain the previously [verified layout](../2026-12-12-phone-child-dock/README.md); they are not Files/dock intersection evidence. Pinned [Pi Web file viewer](../2026-12-06/pi-web/captures/desktop-light-files.png) is not a matching child/Files/PTY layout.

## Replay

Freeze by `git archive` and `tar --touch`; copy the pinned offline PlantUML input and run `make build-test IMAGE_TEST=ai-harness:v013-d36c9057 PLANTUML_OFFLINE=1` followed by `make typecheck` on the same archive. The [runner](./run.sh) and [icon hints runner](./hints.sh) use Docker, one worker and zero retries. The [frozen build](./receipts/d36c9057-build.log), [types](./receipts/d36c9057-typecheck.log), [six focused profiles](./receipts/d36c9057-focused.log), [six adjacent child cases](./receipts/d36c9057-children.log), [two PTY lifetimes](./receipts/d36c9057-terminals.log), [eight side/Files Stop controls](./receipts/d36c9057-side.log), [35 owners](./receipts/d36c9057-owners.log), [two icon hint/axe journeys](./receipts/d36c9057-hints.log) and [eight unchanged visuals](./receipts/d36c9057-visual.log) passed. [Exact eager gzip](./receipts/d36c9057-budget.log) is 184,314 B against the unchanged 184,320 B cap. [Checksums](./SHA256SUMS) bind receipts and captures.

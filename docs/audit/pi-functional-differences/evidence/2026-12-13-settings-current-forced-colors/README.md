# Keep current Settings navigation distinct from keyboard focus

**Bounded VIS-10 / VIS-06 evidence.** The Settings category strip and contextual links already use `aria-current="page"` and reserve a three-pixel border. Chromium forced colors renders the nominally transparent borders on inactive links as visible link-colored lines, making them look selected too. The lazy `packages/web/src/settings.css` paints only the inactive links' reserved borders with the system `Canvas` color in forced colors. It preserves dimensions, the current link's visible edge, focus outline, attributes, and ordinary theme styles. No navigation, save, or trust behavior changes.

## Reviewed scope

| Profile | Before | Candidate |
|---|---|---|
| EN dark 1280×900 | [All borders visible](./captures/en-dark-1280-before.png) | [Only current edges visible](./captures/en-dark-1280-after.png) |
| FR light 1280×900 | [All borders visible](./captures/fr-light-1280-before.png) | [Only current edges visible](./captures/fr-light-1280-after.png) |

Tab from Close places the outline on General while Models keeps its bottom edge and the exact Model context link keeps its left edge. The tested inactive borders match the panel background; the current borders differ. Enter moves the category marker to General and Back restores Models and its detail. The intercepted configuration transport records no configuration write. The app theme preferences are paired; Chromium's emulated forced-colors palette is the same in these two captures, not two OS schemes or an AT test. The mobile category picker is not styled by this rule. Four ordinary EN desktop/mobile light/dark model cases replay six existing references without updates. The reviewed mobile references are existing model-detail crops, not new French or mobile forced-colors captures.

## Candidate and failed commands

`eb0d1d865defb1589262103aae64a8c5af032a5c`, `ai-harness:v013-eb0d1d86`, [image ID](./receipts/image.txt). Extract `git archive eb0d1d86` with `tar --touch`; stage the pinned offline PlantUML JAR and run `make typecheck IMAGE_TYPECHECK=ai-harness:v013-eb0d1d86 PLANTUML_OFFLINE=1`. Frozen build and workspace/parity types pass; [184,310 B eager](./receipts/budget.txt) under the unchanged 184,320 B cap, 49 JS chunks and 140 Web dist entries.

- Two separate test-only overlays on `bc8218fe` (`sha256:3b57b5a1891e106d6c83099db648d0df01760e69d7f20b77060ae7f8af8047f8`) use the standard browser command in [the runner](./run.sh), restricted to `-g 'Settings keeps current navigation'` with list reporting. Copy only the corresponding spec before starting the container. The first exposes the missing proposed underline in both languages; the [final diagnostic](./receipts/border-before.log.gz) isolates the actual inactive-border defect in both languages: `rgb(0, 0, 159)` instead of the `rgb(255, 255, 255)` panel background.
- The first product proposal `5411ad10` adds an underline, but fails the eager cap at **184,323 B** before typecheck or browser cases. The retained CSS uses the already reserved border instead of adding another marker; no limit is changed.
- The frozen runner passes **6/6 browser cases** on the standard host (two new emulation cases and four ordinary controls) and **40/40 Web tests** separately (33 settings navigation, seven locale). No snapshot updates or separate source HTTP, emitted Server, physical-device, or AT evidence.

VIS-10 and VIS-06 remain PARTIAL. The bounded Settings-state fix does not qualify every Settings control, mobile/desktop modes in an actual system palette, or the full QA-01 matrix.

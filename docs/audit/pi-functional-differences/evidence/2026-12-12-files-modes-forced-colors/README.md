# Keep active Files modes visible beyond keyboard focus in forced colors

Frozen `458582e268a17562067ed6a7517e569a9be66ade`, Docker `ai-harness:v013-458582e2`, [exact image ID](./receipts/image.txt). This is separate from the [selected file tab](../2026-12-12-file-tabs-forced-colors/README.md): the reader's Source/Preview/Diff and explorer's Files/Changes are pressed-state buttons, not file tabs. Their selection previously used a background and inset shadow, which did not distinguish the active Source in forced colors. The lazy `packages/web/src/workspace-panel.css` gives the existing pressed buttons a 2 px `ButtonText` bottom border in that mode. The normal style, focus rendering, state and file operations are unchanged.

## Exact behavior and display review

The existing two EN/FR keyboard cases were extended, not duplicated. With `second.txt` selected, Tab from Source focuses Preview without changing the pressed mode. Space changes the mode and its marker while keeping focus on Preview. In the explorer, the same Tab/Space sequence moves focus and then selection from Files to Changes. Enter restores Source and the exact Unicode text. The original conversation route and unsent draft remain; no file deletion or agent run is sent. The shared reader selector also applies to Diff, but this test does not activate Diff or exercise real Git.

- Desktop EN/dark 1440: [reader before](./captures/en-dark-1440-before-reader-mode.png), [reader after](./captures/en-dark-1440-after-reader-mode.png), [explorer after](./captures/en-dark-1440-after-explorer-mode.png).
- Narrow FR/light 390: [reader before](./captures/fr-light-390-before-reader-mode.png), [reader after](./captures/fr-light-390-after-reader-mode.png), [explorer after](./captures/fr-light-390-after-explorer-mode.png).

Reviewed the marker and focus separately: the short line identifies Source or Files even with the system focus ring on Preview or Changes. The existing file-tab underline remains separate. Reader text stays legible; narrow screenshots cover the main composer, so draft retention is established by its value, not its visibility. This is Chromium forced-colors emulation with keyboard input and intercepted API, not OS/AT, physical touch, real Git or filesystem authority evidence.

## Candidate verification

Use `git archive 458582e2` extracted with `tar --touch`; stage the pinned `build-inputs/plantuml.jar`. `make build-test IMAGE_TEST=ai-harness:v013-458582e2 PLANTUML_OFFLINE=1` and `make typecheck IMAGE_TYPECHECK=ai-harness:v013-types-458582e2 PLANTUML_OFFLINE=1` both pass ([build](./receipts/build.log.gz), [types](./receipts/typecheck.log.gz)). The [bundle receipt](./receipts/budget.txt) records 184,310 B eager against the unchanged 184,320 B cap, 49 JS chunks and the [built manifest](./receipts/candidate-web-assets.txt).

| Receipt | Outcome |
|---|---|
| [Red probe](./receipts/red.log.gz) | `3fa80a68` image with only the extended spec overlaid before start; `-g 'forced colors distinguish'`. Two failures at the Source marker (0 px versus 2 px) after Tab and the pressed-state check. Stopped before the new explorer assertions. |
| [File controls](./receipts/controls.log.gz) | [Runner](./run.sh), standard config, one worker, zero retries, internal bridge. **11 passes** including the two extended profiles, existing maximize/restore, narrowed layouts and delayed-read retirement. |
| [Files gallery](./receipts/standard.log.gz) | **6 passes**, standard config, no snapshot update. The six ordinary light/dark desktop/tablet/phone frames are [byte-identical](./receipts/ordinary-comparison.txt) to the [previously reviewed frames](../2026-12-12-files-gallery/README.md). |
| [Web owner](./receipts/owners.log.gz) | **8 passes** in `workspace-panel-boundary.test.ts`, one worker, network-none. |

**Disposition:** the pressed-mode control slice of VIS-10 has forced-color before/after evidence without changing ownership. Other menus and native AT, broader Files layout combinations and whole QA-01 remain separate. No criterion promotion.

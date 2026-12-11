# Keep long YAML values readable in Markdown preview — 2026-12-11

**Frozen candidate:** `d0c752a41b34dafe4bd259aec5d56068b57c904b`; repository test image `sha256:b9886d1c5cb58b5846de047ff5cb4cba84efef74771fb7062e97b81a593e9b45`. VIS-05, VIS-09, VIS-10 and QA-01 remain PARTIAL. The lazy WorkspacePanel stylesheet lets a long unbroken value wrap inside the expanded YAML disclosure. This changes rendering only: the preview still displays literal whitespace and text, and the Source view, file bytes, native disclosure and file owner remain unchanged.

## Verification

- The [baseline `89a4899c`](./receipts/red.exit) fails all four checks: the expanded YAML overflows horizontally by 827 px at FR 320, 757 px at EN 390 and 627 px on both desktops. The [candidate](./receipts/d0c752a4-display.exit) has zero local horizontal overflow and the `finÉté` suffix is inside the visible reader in each profile. The whole DOM text still exactly matches the original two-line YAML. The existing coarse edge tap, desktop Enter, localized name, no extra `/api/files/content` read, exact address, retained draft and no run or command dispatch remain checked. Four short-landscape reader neighbors pass in the same lane.
- Frozen [build](./receipts/d0c752a4-build.exit) and [typecheck](./receipts/d0c752a4-typecheck.exit) pass with unchanged budgets. [15 focused source/HTTP cases](./receipts/d0c752a4-owners.exit), [10 reader neighbors](./receipts/d0c752a4-neighbors.exit), [16 no-update controls](./receipts/d0c752a4-visual.exit) and [four real Server file preview cases](./receipts/d0c752a4-native.exit) run separately. The new long-YAML case uses intercepted synthetic files, not a physical touch or screen-reader measurement. Existing goldens were not updated.

## Visual review

| Profile | Before → after | Composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | The exact suffix is visible rather than clipped. The expanded YAML uses more of the vertical scroll area; the Markdown heading is partially below the fold and the footer stays in place. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | The value wraps to fit without horizontal panning. `Notes` remains visible below the disclosure, with the body farther down in the reader scrollport. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | The full value fits in the right column; the focused summary, preview body and independent chat/draft remain distinct. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | The localized summary and outline stay in place, while wrapped text moves the Markdown body down inside the same column. |

See the [decoded comparison](./receipts/decoded-comparison.txt). The matched fixture is expanded in both states; collapsed density is unchanged by the `pre` rule. Pinned Pi Web `0.21.0` [phone Files](../2026-12-06/pi-web/captures/mobile-light-files.png) and [desktop Files](../2026-12-06/pi-web/captures/desktop-light-files.png) start the Markdown body directly under a compact document header. AiHarness retains an explicit metadata disclosure and footer; the fit trades vertical reading space for making the whole value visible across the column. Pi's fixtures do not show expanded frontmatter, and neither landscape expanded YAML nor broader preview parity is qualified here.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-d0c752a4 PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [display config](./written-files.config.ts), [native config](./reader-controls.config.ts) and [checksums](./SHA256SUMS). To obtain the red, copy the candidate `e2e/files.spec.ts` into a disposable `89a4899c` container and run the same display config selecting `reader frontmatter target` only.

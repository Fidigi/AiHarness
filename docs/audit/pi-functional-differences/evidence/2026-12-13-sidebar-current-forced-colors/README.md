# Keep the current Sidebar conversation visible in forced colors

**Bounded VIS-10 evidence.** The current Sidebar row normally uses a selected background and inset shadow. Neither provides a distinct selected-row edge in Chromium forced colors. The lazy `packages/web/src/sidebar.css` adds a 3 px inline-start `CanvasText` border to the existing current row only in that mode. It does not change ordinary styling, selection, the link address, or the actions menu.

The existing search/refresh browser cases add a second saved row as a control. After the same real browser refresh gesture, the current link still has `aria-current="page"`. Tab from that link places the outline on its named Conversation actions button while the current row retains the border and the neighbor has none. The address stays on the same checkout and conversation, and no model request is dispatched. APIs are intercepted; the test does not open the actions menu or establish application permissions.

| Profile | Before | Candidate |
|---|---|---|
| EN light 1440×844 | [Before](./captures/en-light-1440-before.png) | [After](./captures/en-light-1440-after.png) |
| FR dark 1440×844 | [Before](./captures/fr-dark-1440-before.png) | [After](./captures/fr-dark-1440-after.png) |
| FR light 320×844 | [Before](./captures/fr-light-320-before.png) | [After](./captures/fr-light-320-after.png) |
| EN dark 390×844 | [Before](./captures/en-dark-390-before.png) | [After](./captures/en-dark-390-after.png) |

The reviewed pairs show a dark marker on the light system palette and a light marker on the dark palette, distinct from the outline at the other end of the row. The French search placeholder and row metadata remain truncated in constrained widths. The tooltip can extend beyond the Sidebar edge, and the focus outline is partly clipped at the right side; those existing issues are not addressed. This is Chromium emulation, not physical touch or screen-reader speech.

## Verification

`ad0887bc6e26a27b125fffccefa5835c483ddccd`, `ai-harness:v013-ad0887bc`, [image ID](./receipts/image.txt). Extract `git archive ad0887bc` with `tar --touch`, stage the pinned offline PlantUML JAR and run `make typecheck IMAGE_TYPECHECK=ai-harness:v013-ad0887bc PLANTUML_OFFLINE=1`. Frozen build and workspace/parity types pass; [184,318 B eager](./receipts/budget.txt) under the unchanged 184,320 B cap, 49 JS chunks and 140 Web dist entries.

- The [predecessor overlay](./receipts/before.log.gz) on `e4a2293a` (`sha256:1e2820bcd692bfc4281878418dd9c35e67f80fe342db8479704c26128adaec30`) copies only the current spec to an unstarted container. Use the same `browser` command from [the runner](./run.sh), with list reporting. All four cases reach the marker assertion and fail at **0 px vs 3 px**.
- The frozen runner passes **4/4 browser cases** on the standard host and **5/5 native-link Web owner tests** separately, one worker and zero retries in the browser. No source HTTP, emitted Server or AT claim comes from these commands.
- The ordinary session-lifecycle gallery is **2/6 on both images**. Tablet light/dark pass, and the [four failed actuals are byte-identical across the two images](./receipts/visual-comparison.txt) with matching Playwright diff counts (10,362–32,210 pixels). Both failed commands are retained, with [desktop light](./ordinary/session-lifecycle-desktop-light-actual.png), [desktop dark](./ordinary/session-lifecycle-desktop-dark-actual.png), [mobile light](./ordinary/session-lifecycle-mobile-light-actual.png), and [mobile dark](./ordinary/session-lifecycle-mobile-dark-actual.png) actuals. No references, tolerances or masks were updated; the ordinary gallery remains open separately.

VIS-10 remains PARTIAL. No whole-product, QA-01, or criterion promotion.

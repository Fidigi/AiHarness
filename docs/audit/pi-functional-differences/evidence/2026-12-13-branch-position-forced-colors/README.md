# Keep the current branch position visible in forced colors — 2026-12-13

**Bounded VIS-10 evidence on `792f6e4f577b9edeb2cdc8a34368449ffcddbfa2`.** The branch chooser already named the current position, disabled its button, and marked it with `aria-current`. Its ordinary background and inset shadow did not mark that position in Chromium forced colors. The lazy `session-history.css` adds a 3 px inline-start `CanvasText` edge to the current position only in that mode. It leaves the native row state, ordinary style, branch selection, draft and focus owners alone.

The existing [native branch journey](../2026-12-10-branches/README.md) verifies the canonical position and actual branch selection. The new intercepted cases open the chooser on an exact saved session; Tab from search focuses the enabled sibling while the disabled current row stays named, marked and visible. Escape closes the chooser, keeping the route and unsent Unicode draft. No history mutation or model-turn POST. This does not claim where focus lands after Escape or that the intercepted history request proves ownership.

| Chromium profile (844 px high) | Before | After |
| --- | --- | --- |
| EN light 1440 | [Before](./before/en-1440.png) | [After](./after/en-1440.png) |
| FR dark 1440 | [Before](./before/fr-1440.png) | [After](./after/fr-1440.png) |
| FR light 320 | [Before](./before/fr-320.png) | [After](./after/fr-320.png) |
| EN dark 390 | [Before](./before/en-390.png) | [After](./after/en-390.png) |

Reviewed light and dark system palettes: the edge is on the disabled answer row and does not replace the enabled question's outline. Both labels and the draft are visible. The French search placeholder still truncates at 320 px. These are keyboard-driven viewports, not coarse-pointer, physical keyboard or headed AT tests. Private/root non-message positions do not gain a marker.

- **Predecessor:** overlay only the new spec on `d467efae` and select `branch position in forced colors` with the [standard browser runner](./run.sh). All four cases fail at **0 px vs 3 px** after current-row and neighbor focus assertions pass.
- **Rejected build:** `47652e10` fails before candidate browser/types at **184,321 / 184,320 eager gzip bytes**. The retained selector is scoped to the history owner without the redundant branch-panel ancestor. Build and types pass at **184,317 / 184,320 B** and 49 JS chunks; the cap is unchanged.
- **Frozen browser:** **8/8** on the standard host (four new branch cases and four existing read-only checkout-anchor controls). **2/2** separate emitted Server/built Web tests exercise real branching at root and below a retained turn with disposable journals and loopback provider. They verify native journal/branch behavior, not forced-colors paint. **36/36** independent Core branch-admission tests. Separate logs, native reports and exits in `receipts/`; no screenshot reference changes or aggregate run.

Freeze with `git archive` + `tar --touch`; stage offline `build-inputs/plantuml.jar` SHA-256 `71972b58fe9208a78bbed614c806042b8404ca5f24022581d986bd9a1cc9463e`. Run `make typecheck IMAGE_TYPECHECK=ai-harness:v013-792f6e4f PLANTUML_OFFLINE=1`. [Image ID](./receipts/792f6e4f-image.txt), [budget](./receipts/792f6e4f-budget.txt), and [runner](./run.sh). No policy, trust or whole-product qualification change; VIS-10 remains PARTIAL and SES-05 is not reclassified.

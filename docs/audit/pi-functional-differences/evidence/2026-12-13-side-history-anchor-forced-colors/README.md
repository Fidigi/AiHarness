# Side history anchor distinct from keyboard focus — 2026-12-13

**Bounded PAR-03 / VIS-10 evidence.** Retained candidate `2c387029ec1fa6bade900fe056349d0d1c5d53de`. The native side journal already resolves an exact `around` request and exposes the selected article as `aria-current="location"`. In Chromium forced colors the entry looked like its neighbors. The lazy `side-chat.css` adds a 3 px inline-start `CanvasText` edge to the current article in that mode only. No history policy, send/stop, focus or route logic changed.

The [existing side-history evidence](../2026-12-10-side-history/README.md) checks native paging and guarded reads. The new emitted-Server cases stage a parent draft, open an older saved side message beyond the current 80-message window, stage a separate side draft, and move keyboard focus to Latest messages. Only the exact visible anchor gains the edge; the next entry keeps 0 px. Turning off forced colors removes the edge. Activating Latest displays the live tail and removes the anchor from the rendered window without rewriting the existing deep-link address or replacing either draft. The one journal GET carries the exact anchor, parent and cwd with limit 80. No model, command or session mutation is issued by the browser (existing read receipts are not counted as mutations here).

| Chromium keyboard profile (844 px high) | Predecessor forced | Candidate forced | Candidate ordinary |
| --- | --- | --- | --- |
| EN light 1440 | [Before](./before/en-1440-forced.png) | [After](./after/en-1440-forced.png) | [Ordinary](./after/en-1440-ordinary.png) |
| FR dark 1440 | [Before](./before/fr-1440-forced.png) | [After](./after/fr-1440-forced.png) | [Ordinary](./after/fr-1440-ordinary.png) |
| FR light 320 | [Before](./before/fr-320-forced.png) | [After](./after/fr-320-forced.png) | [Ordinary](./after/fr-320-ordinary.png) |
| EN dark 390 | [Before](./before/en-390-forced.png) | [After](./after/en-390-forced.png) | [Ordinary](./after/en-390-ordinary.png) |

Reviewed the marker and separate Latest focus ring in both system palettes. The parent composer is hidden behind the side pane at phone widths but its value is checked independently. The offline indicator of the network-none fixture remains visible. The CSS adds no extra padding, so the narrow marker is immediately adjacent to the text. No physical input, headed AT speech or exact scroll-distance claim.

## Verification

- **Predecessor overlay `792f6e4f`:** only the test and historical emitted-host config copied before startup. `-g 'native side history anchor marker'`: four failures at **0 px vs 3 px**, after exact article, viewport and Latest focus checks. Logs, exits and report retained.
- **Rejected candidate `6465026c`:** Web build refused **184,327 / 184,320 B** eager, before types or browser body. Retain the failure; no cap change. `2c387029` uses the scoped edge alone.
- **Frozen retained image:** **6/6** emitted Server/built Web with disposable journals, synthetic credentials and loopback fixtures, including four added cases and two unchanged A/B/A late-anchor retirement cases. Separate source HTTP **2/2** and Core **3/3**. One worker, zero retries; all these commands are network-none. No new CLI, full root, aggregate E2E or Pi Web result. No screenshot reference changes.

Freeze `git archive` + `tar --touch`; stage offline `build-inputs/plantuml.jar` SHA-256 `71972b58fe9208a78bbed614c806042b8404ca5f24022581d986bd9a1cc9463e`. `make typecheck IMAGE_TYPECHECK=ai-harness:v013-2c387029 PLANTUML_OFFLINE=1` passes image build and workspace/parity types, [184,319 / 184,320 B eager](./receipts/2c387029-budget.txt), 49 JS chunks. [Image ID](./receipts/2c387029-image.txt), [runner](./run.sh), separate exits, reports and logs are retained. PAR-03 and VIS-10 stay PARTIAL.

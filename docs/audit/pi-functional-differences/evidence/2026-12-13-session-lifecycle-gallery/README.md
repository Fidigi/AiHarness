# Session lifecycle gallery reconciliation — 2026-12-13

**QA-01 remains PARTIAL.** Test-only candidate `254c9f8bc9568f07a8f83948b7c0322429479f6e`; no product, permission, runner, fixture or tolerance change.

The [previous checks](../2026-12-13-sidebar-current-forced-colors/README.md) remain 2/6 on both images with four reproducible ordinary failures. All six old English references last changed at `b0797f5d`. Reviewed desktop and phone pairs in both themes: the old inline actions became a named row menu, project/checkout grouping is visible, and the desktop Sidebar is narrower with the newer toolbar, transcript and composer layout. The selected row title elides on desktop but is readable in the toolbar and menu. The narrow phone drawered menu covers part of the background conversation as expected. The two tablet references are unchanged; their comparisons pass within the existing tolerance, not necessarily byte-for-byte with a fresh capture.

The existing gallery checked only that a Generate title menu item was visible after rerender. The strengthened scenario starts from the current native link, checks the exact row and toolbar titles, unchanged URL, one POST to the parent session’s `/auto-name` endpoint and no model-turn POST, then reopens the same row’s menu and checks the named action is fully in viewport. On the `ad0887bc` image with only the test overlay, `--update-snapshots=changed` proposed four references, each byte-identical to the already archived actual ([comparison](./receipts/proposal-comparison.txt)). No other references changed. The accepted images live in `e2e/visual.spec.ts-snapshots/`; the earlier failed actuals and logs stay separate.

| Frozen owner | Result | Boundary |
| --- | --- | --- |
| Standard `visual.spec.ts` session lifecycle selector | 6/6 without updates | Intercepted API, EN 1440×900, 820×1180 and 390×844, light/dark, unchanged 0.02 tolerance |
| `sessions.spec.ts` Sidebar search/refresh controls | 4/4 | Distinct intercepted navigation/forced-colors checks: EN light and FR dark 1440, FR light 320, EN dark 390 |
| `session-title-production.config.ts` direct runner | 3/3 | Separate emitted Web/real metadata producer and SSE ownership with disposable local data; not the mocked auto-title UI flow or a canonical Make export |
| Frozen `make typecheck` (including image build) | Exit 0 | All 140 Web dist entries byte-identical to `ad0887bc`; 184,318 / 184,320 eager bytes on that identical output |

Reviewed the separate [EN dark desktop](./captures/en-dark-1440-title.png) and [FR light phone](./captures/fr-light-390-title.png) title captures: exact literal title/notice and focused Unicode draft remain visible, including the fixture's offline indicator. These are not French equivalents of the gallery menu or evidence of live provider traffic or AT speech.

Freeze: `git archive` + `tar --touch`; stage offline `build-inputs/plantuml.jar` SHA-256 `71972b58fe9208a78bbed614c806042b8404ca5f24022581d986bd9a1cc9463e`; `make typecheck IMAGE_TYPECHECK=ai-harness:v013-254c9f8b PLANTUML_OFFLINE=1`. The [runner](./run.sh) records the focused no-update selectors. See [image ID](./receipts/image.txt), [Web manifest](./receipts/web-assets.txt), and separate exits, compressed logs and JSON reports in `receipts/`. No fresh Pi Web pair, full visual suite, aggregate export or §10 matrix qualification.

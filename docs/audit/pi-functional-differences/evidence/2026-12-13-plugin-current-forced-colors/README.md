# Keep only the selected plugin row marked in forced colors — 2026-12-13

**Bounded VIS-10 / VIS-06 evidence on `d467efaef16f9a71a101990e0f4a882b8e1a28ea`.** Chromium can map the reserved transparent edge of an inactive package button to the same foreground color as the current button's edge. The lazy `settings.css` sets only inactive plugin rows' left border to the system `Canvas` in forced colors. Current `aria-current`, detail selection, narrow Back behavior and the independent focus ring are unchanged. Browsing does not admit executable plugins or trigger checks, configuration writes or model work.

The [ordinary catalogue gallery](../2026-12-13-plugin-catalog-gallery/README.md) already verifies selection/persistence, responsive detail and focus. The extended cases first make the existing ordinary comparisons. In forced colors they focus the exact project row while the global row remains current, with both fully in view. With focus moved to Filter to inspect selection independently, Enter on the project row changes the detail; on narrow view Back restores row focus. The tests take focus off both rows again and verify the edge moves to the exact new current row, the old one has the inactive color, and the URL and no-write assertion hold.

| Chromium profile | Predecessor focus checkpoint | Candidate focus checkpoint |
| --- | --- | --- |
| EN light desktop 1440×900 | [Before](./before/desktop-light.png) | [After](./after/desktop-light.png) |
| FR dark desktop 1440×900 | [Before](./before/desktop-dark.png) | [After](./after/desktop-dark.png) |
| EN light tablet 820×1180 | [Before](./before/tablet-light.png) | [After](./after/tablet-light.png) |
| FR dark tablet 820×1180 | [Before](./before/tablet-dark.png) | [After](./after/tablet-dark.png) |
| EN light phone-width 390×844 | [Before](./before/mobile-light.png) | [After](./after/mobile-light.png) |
| FR dark phone-width 390×844 | [Before](./before/mobile-dark.png) | [After](./after/mobile-dark.png) |

Reviewed the pairs: full focus ring on the project button and separate global edge in both system palettes. The before checkpoint already shows those shapes while a row owns focus; the computed-color comparison with focus on Filter is the independent evidence of the inactive edge problem. Standalone source text still elides at 390 px. Keyboard-driven viewports and intercepted catalogue, not coarse-pointer, native screen-reader or executable-admission qualification.

## Verification

- Initial test overlay on `563acbd2`: **6/6**, but sampled the inactive reference while focused. Expanded test-only `f98eba16`: **0/6**, comparing a focused reference color to the selected focused row after switching (same forced focus color). Retained both results. A separate corrected oracle overlay on that image measured unfocused rows and reported **five equal-border assertion failures before the switch** (white-on-white comparison in dark, black-on-black in light) plus **one worker SIGSEGV at 0 ms**. No render assertion or native cause is inferred for that sixth attempt.
- Frozen candidate **6/6** catalogue tests including unchanged ordinary snapshots, no update or tolerance/mask changes; all six ordinary post-comparison captures were [byte-identical to the initial overlay](./receipts/capture-comparison.txt). Independent Settings category marker cases **2/2** and Web Settings locale owner **7/7**. No whole browser or cross-product claim.
- Freeze `git archive` + `tar --touch`; stage offline `build-inputs/plantuml.jar` SHA-256 `71972b58fe9208a78bbed614c806042b8404ca5f24022581d986bd9a1cc9463e`. `make typecheck IMAGE_TYPECHECK=ai-harness:v013-d467efae PLANTUML_OFFLINE=1` passes image build and types. [Image ID](./receipts/d467efae-image.txt), [184,317 / 184,320 eager gzip bytes](./receipts/d467efae-budget.txt) and separate logs, exits and reports retained.

In that image, use the standard browser configuration, isolated `aih-v013-composer-2057` network, `CI=1` and `PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/report.json`. Run `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test e2e/visual.spec.ts e2e/settings-navigation.spec.ts -g 'Régression visuelle du catalogue de plugins|Settings current' --config=playwright.config.ts --workers=1 --retries=0 --reporter=list,json` (only the catalogue matches), then the separate `e2e/settings-navigation.spec.ts` selection `-g 'Settings keeps current navigation'` with the same options. The locale owner runs `node --no-maglev --no-turbofan node_modules/vitest/vitest.mjs run packages/web/src/components/settings-locale.test.ts --maxWorkers=1` in network-none.

VIS-10 and VIS-06 remain PARTIAL. No fresh Pi Web evaluation or policy change.

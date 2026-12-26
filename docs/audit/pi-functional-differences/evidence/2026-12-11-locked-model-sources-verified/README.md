# Inspect a locked model's tool capability from composer Sources

VIS-03 remains **PARTIAL**. Candidate `ebd30ed19a6c4374aa65580b629d41606f60c6e3` ([Docker image ID](./receipts/ebd30ed1-image.txt)) fixes the [previously blocked locked-model slice](../2026-12-11-locked-model-sources/README.md). A saved session with an environment-locked model cannot focus the disabled input to load its catalog. Explicitly opening **Sources and defaults** now uses the same guarded session-catalog loader as model focus. It does not substitute the workspace bootstrap catalog, change model admission or save settings. The ticket, mounted owner and exact view checks are unchanged. Reusing the existing effective-setting fallback removes duplicated expressions without changing lock or precedence rules.

## Evidence

The [test-only overlay](./baseline.patch) on `b982e710` fails all four locked-model profiles: no session catalog is admitted, so the synthetic model's unsupported Tools preset stays enabled ([baseline log](./receipts/baseline.log)). The first changed candidate, `143b0ad3`, was rejected at **184,325 B** eager gzip against the unchanged **184,320 B** cap ([build log](./receipts/143b0ad3-build.log)); it did not reach browser or typecheck. The verified image fits at **184,310 B** ([exact measurement](./receipts/ebd30ed1-budget.log)).

The [four locked cases](./receipts/ebd30ed1-focused.log) require one workspace bootstrap GET, then exactly one GET with both `projectId` and the saved `sessionId` after explicit Sources open. The model stays disabled, Sources visibly identifies the server environment as locked, and Tools shows the workspace source, `Auto · read-only` and the localized unsupported-capability reason. Thinking remains locked at `Auto · low`. No configuration, session or run write occurs. The two desktop cases retain the exact `notes.md` reader. On phones, Escape returns to More, then the focused original draft and Send stay wholly visible and hit-testable when controlled viewport signals shrink the input area. Four unlocked controls still use the focus-loaded path.

| Chromium profile | Sources and visible reason | Controlled keyboard reduction |
| --- | --- | --- |
| FR/light 320×640 | [PNG](./captures/fr-light-320-sources.png) | [370 px, 16 px offset](./captures/fr-light-320-reduced.png) |
| EN/dark 390×844 | [PNG](./captures/en-dark-390-sources.png) | [505 px, 16 px offset](./captures/en-dark-390-reduced.png) |
| EN/light 1440×900, adjacent Files | [PNG](./captures/en-light-1440-sources.png) | — |
| FR/dark 1440×900, adjacent Files | [PNG](./captures/fr-dark-1440-sources.png) | — |

At 320 px a wheel scroll is needed to expose the full reason; the native model field truncates the placeholder on phones. The clipped label is not a new compact selector or an all-states qualification. The catalog/viewport cases intercept HTTP and viewport signals; the distinct native neighbor tests do not establish native locked-model or real OS keyboard qualification. No new Pi Web equivalence claim; the existing [paired composer comparison](../2026-12-10-pi-composer/README.md) remains separate.

## Replay

Freeze by `git archive` and `tar --touch`; copy the pinned PlantUML input and run `make build-test IMAGE_TEST=ai-harness:v013-ebd30ed1 PLANTUML_OFFLINE=1`, followed by `make typecheck` on the same archive. The [runner](./run.sh) uses one worker and zero retries in Docker. [Build](./receipts/ebd30ed1-build.log), [types](./receipts/ebd30ed1-typecheck.log), [five explicit defaults cases](./receipts/ebd30ed1-defaults.log), [eight responsive controls](./receipts/ebd30ed1-responsive.log), [native checkout and Files neighbors](./receipts/ebd30ed1-native.log), [owner tests](./receipts/ebd30ed1-owners.log) and [eight unchanged visuals](./receipts/ebd30ed1-visual.log) passed. A [wrong short SHA launch](./receipts/host-launch.txt) was stopped before Docker execution. [Checksums](./SHA256SUMS) bind captures and receipts.

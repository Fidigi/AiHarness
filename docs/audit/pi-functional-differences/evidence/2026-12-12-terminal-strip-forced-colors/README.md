# Keep the current terminal strip visible in forced colors

Frozen `d0b141a16481e227b08624569ae32895c2d51807`, Docker `ai-harness:v013-d0b141a1`, [exact image ID](./receipts/image.txt). Existing terminal tests covered resize/reveal, focus, selected `aria-current`, and the exited status marker in forced colors, but not a visible current row when focus moved to another control. The current row's background and inset shadow disappear under forced colors. The lazy `terminal-panel.css` now gives only the existing current row a 2 px `ButtonText` bottom border in that mode. The normal palette, focus logic, tab state and PTY authority remain unchanged.

## Exact boundary

The four existing strip scenarios are extended in place. Four synthetic terminal IDs are established by the existing fixture. Resize keeps the selected name and Close reachable and the same xterm mounted. After enabling forced colors, Tab from the current terminal button focuses its exact Close; the current row retains `aria-current` and a visible border distinct from focus, and an inactive row has no border. This focus transition creates no fifth terminal and sends neither input nor DELETE. Intercepted API, not a physical PTY lifecycle assertion. Separate native controls below exercise actual PTY input and retirement.

| Profile | Before | After |
|---|---|---|
| FR/light 320 | [capture](./captures/fr-light-320-before.png) | [capture](./captures/fr-light-320-after.png) |
| EN/dark 390 | [capture](./captures/en-dark-390-before.png) | [capture](./captures/en-dark-390-after.png) |
| EN/light 1440 | [capture](./captures/en-light-1440-before.png) | [capture](./captures/en-light-1440-after.png) |
| FR/dark 1440 | [capture](./captures/fr-dark-1440-before.png) | [capture](./captures/fr-dark-1440-after.png) |

The selected strip now has a line even while the neighboring Close has keyboard focus. Narrow crops expose only the current long name and actions; the name is clipped visually as before. The long localized Close hint remains above the dock and can cover underlying empty-state copy. Close focus outline is clipped at strip edges but remains distinguishable from the bottom marker; this change does not claim uniform focus-ring geometry, hint placement, OS high-contrast testing or AT speech.

## Verification

Freeze by `git archive d0b141a1` extracted with `tar --touch`; stage the pinned `build-inputs/plantuml.jar`. `make build-test IMAGE_TEST=ai-harness:v013-d0b141a1 PLANTUML_OFFLINE=1` and `make typecheck IMAGE_TYPECHECK=ai-harness:v013-types-d0b141a1 PLANTUML_OFFLINE=1` both pass ([build](./receipts/build.log.gz), [types](./receipts/typecheck.log.gz)). The [bundle receipt](./receipts/budget.txt) records **184,309 B** eager against the unchanged 184,320 B cap and 49 JS chunks. The first formulation `c474d9d0` reached **184,323 B** and [failed the bundle gate](./receipts/c474d9d0-build.log.gz); no test bodies ran on that image. The retained selector is scoped to the owning switcher. [Built assets](./receipts/candidate-web-assets.txt) are recorded, not claimed byte-identical to the predecessor.

| Receipt | Outcome |
|---|---|
| [Red probe](./receipts/red.log.gz) | `458582e2` image, only the strengthened spec copied before start, four failures (0 px instead of 2 px) after Tab and current-state assertions. |
| [Focused](./receipts/focused.log.gz) | Four EN/FR light/dark desktop/narrow Chromium passes, standard config, one worker and zero retries. |
| [Actual touch PTY](./receipts/native.log.gz) | One existing native case passes at 320px: explicit fixture trust, real HTTP/PTY, one-shot modifiers/application cursors and exact PTY cleanup. No forced-colors test on a physical device. |
| [HTTP owner](./receipts/owners.log.gz) | Two source-HTTP native PTY cases pass on network-none (UTF-8 input/replay, expiry and process retirement). |
| [Ordinary gallery](./receipts/visual.log.gz) | Six existing desktop/tablet/phone light/dark references pass without snapshot update. |

[Reproduction runner](./run.sh) keeps the intercepted browser, real PTY browser and HTTP paths separate. **Disposition:** bounded VIS-10 state/focus work; no shared panel model, wider AT or QA-01 promotion.

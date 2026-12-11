# Session Information clipboard feedback — 2026-12-11

**Frozen candidate:** `8c3f3049e567177de192f889210e49d8084874da`; repository test image `sha256:4399357c44dafe5fac51832fa2a53a2a6990e23f4970e52cd40efbe4aa94828a`. VIS-10 and QA-01 remain PARTIAL. The ID, session file and workspace each retain their native Copy button and exact value. Each button now has a translated field-specific accessible name and its own status next to the value. The existing clipboard hook reports success only after the write resolves. Refusal does not move focus, change panels, or trigger a fallback write. The session endpoint, export link, trust and run controls are unchanged.

## Verification

- Four [baseline `c77acfa8` cases](./receipts/red.exit) lack the ID's refusal status after the injected clipboard write rejects. Four [candidate Chromium cases](./receipts/8c3f3049-display.exit) verify the localized refusal, empty clipboard and retained keyboard focus, then the explicit successful copy of each exact synthetic value in turn, with the appropriate status in its own row. The same journeys preserve the previous Close checks, exact URL, draft and export link, with no run or command POST and no page error. APIs and the clipboard are intercepted; this does not certify OS clipboard permissions or AT speech.
- Frozen [build](./receipts/8c3f3049-build.exit), [typecheck](./receipts/8c3f3049-typecheck.exit), [27 source tests](./receipts/8c3f3049-owners.exit), [nine responsive neighbors](./receipts/8c3f3049-neighbors.exit), [the diagnostics/export browser neighbor](./receipts/8c3f3049-details.exit) and [14 no-update visuals](./receipts/8c3f3049-visual.exit) passed. Two [emitted-Server neighbors](./receipts/8c3f3049-native.exit) (Prompt Inspection and Family/empty side) run separately with disposable data and loopback transport. They do not measure clipboard writes. No reference was updated.

## Visual review

| Profile | Before → idle → refusal | Composition |
| --- | --- | --- |
| FR/light 320 × 640 | [before](./before/fr-320-light.png) → [idle](./idle/fr-320-light.png) → [refusal](./refused/fr-320-light.png) | A single `Copie impossible.` line sits under the focused ID action. The cutoff at the bottom of the card remains; lower metrics and export need scrolling. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [idle](./idle/en-390-dark.png) → [refusal](./refused/en-390-dark.png) | The refusal adds one line inside the card; Close, export and composer stay clear. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [idle](./idle/en-1440-light.png) → [refusal](./refused/en-1440-light.png) | The status is next to the copied field, not a toast above the toolbar. All other fields keep their ordering. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [idle](./idle/fr-1440-dark.png) → [refusal](./refused/fr-1440-dark.png) | The focus ring identifies the ID's copy button independently of the adjacent session-file and workspace buttons. |

The [decoded comparison](./receipts/decoded-comparison.txt) finds all four idle pairs pixel-identical. Pinned Pi Web `0.21.0` [light desktop](../2026-12-06/pi-web/captures/desktop-light-history.png) and [dark phone](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) place compact Copy with the code block and show usage in the top strip. Neither capture has a matching clipboard refusal or Information card. AiHarness keeps diagnostics Copy and feedback next to the exact field and reserves no idle status space. No new touch-target sizing, physical touch, mixed-input hint repair or product parity is claimed.

Freeze the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-8c3f3049 PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [display config](./written-files.config.ts), [native config](./settled.config.ts) and [checksums](./SHA256SUMS). To reproduce the red, copy the candidate `e2e/keyboard-responsive.spec.ts` into disposable `c77acfa8` and run the display lane with one worker and zero retries.

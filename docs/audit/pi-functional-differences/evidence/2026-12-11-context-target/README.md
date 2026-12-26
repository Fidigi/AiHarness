# Touch targets for Context disclosures — 2026-12-11

**Frozen candidate:** `b6831d068db48f5061b7123be7ecff6bf8547d0d`; repository test image `sha256:acc61f82aaec89e3dac52aa0cc6cf7d2c75335b1450680cfb42acdc938c89654`. VIS-02, VIS-09, VIS-10 and QA-01 remain PARTIAL. The lazy Context stylesheet gives the existing native prompt, active-tools and individual tool summaries a 44 CSS px minimum height on coarse pointers. The data, initial disclosure states, read boundary and action ownership are unchanged.

## Verification

- Both coarse [baseline `0d25744e` cases](./receipts/red.exit) measure a 34 px summary; both fine-pointer cases pass. Four [candidate profiles](./receipts/b6831d06-display.exit) verify the original literal prompt and exact tool definition. On both phones the summaries meet the height minimum and a tap two pixels inside the lower edge opens `read`; desktop uses Enter and retains focus. Escape returns focus to the existing More or Context button. There is only one exact capabilities GET, no model or command POST, and no change to the URL or unsent draft. The display evidence uses intercepted API data.
- Frozen [build](./receipts/b6831d06-build.exit), [typecheck](./receipts/b6831d06-typecheck.exit), [27 source tests](./receipts/b6831d06-owners.exit), [nine responsive neighbors](./receipts/b6831d06-neighbors.exit), [one existing prompt/tool-preset browser case](./receipts/b6831d06-details.exit) and [14 no-update Information and agent-control visuals](./receipts/b6831d06-visual.exit) passed. Two [emitted-Server neighbors](./receipts/b6831d06-native.exit) run separately using disposable fixtures and loopback transport. Prompt Inspection still separates current instructions from retained post-hook history, and Family opening still does not create a conversation or stop the parent. Neither native neighbor measures the coarse tap. No golden or budget changed.

## Visual review

| Profile | Before → after | Composition |
| --- | --- | --- |
| FR/light 320 × 640 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | Three taller summary rows spend 30 px of vertical space while Context is open. The prompt, reply and draft remain visible. The existing singular count grammar is unchanged. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | The native tool disclosure is more distinct; the transcript begins lower, but the composer stays fixed. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | The compact prompt and tool rows remain unchanged. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | The fine-pointer Context panel and toolbar selection are unchanged. |

The [decoded comparison](./receipts/decoded-comparison.txt) finds both desktop pairs identical. Pinned Pi Web `0.21.0` [light desktop history](../2026-12-06/pi-web/captures/desktop-light-history.png) uses separate System and Tools entries in a shallow top strip; [dark phone history](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) shows the compact collapsed More strip and unobstructed conversation. Neither capture shows the corresponding open inspection state. AiHarness retains one in-flow Context panel and spends additional height only while its coarse summaries are mounted. Long prompt composition with many tool definitions, physical gestures and actual AT speech remain outside this evidence.

Freeze the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-b6831d06 PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [display config](./written-files.config.ts), [chat config](./context-chat.config.ts), [native config](./settled.config.ts) and [checksums](./SHA256SUMS). To reproduce the red, copy the candidate `e2e/keyboard-responsive.spec.ts` into disposable `0d25744e` and select `context disclosure target` using the same display config, one worker and zero retries.

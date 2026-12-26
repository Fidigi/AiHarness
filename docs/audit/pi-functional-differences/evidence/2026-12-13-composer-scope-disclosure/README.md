# Inspect composer sources through the actual narrow-layout disclosure

**Bounded VIS-03 / QA-01 evidence.** Test-only candidate `ea906072228aab2d2cff0059a2953651ed3d923b`. The previous [inline suggestions lot](../2026-12-13-inline-suggestions/README.md) retained Chat at 30/32, with the same two hidden model-source assertions failing on its predecessor. Those commands remain failed.

The direct [summary-only probe](./summary-only.patch) on `d6d197bf` fails **0/2**: the exact `<summary>` exists but does not acquire focus. The [instrumented probe](./probe.patch) confirms why: during Files loading at 1280×720, the chat is 700 CSS px wide, but the input container's usable content width is below the 660 px wide-controls breakpoint. The [recorded DOM](./receipts/summary-layout.json) shows `display: none` on `.composer-options-panel`, a zero-size summary, visible More controls, and focus still in the textarea. This is not a missing localization string or a broken native `<details>` toggle.

An overlay opening More first passes **2/2** at the original size, but can capture the temporary Files loader. The retained test instead uses a 1024×768 desktop, waits for Files in its final sidebar slot, and asserts More and the exact summary are keyboard reachable in the settled narrow column. It reopens options after blur into the model field and after reload. The same assertions still check inherited values, persisted session overrides and cleared overrides in the submitted model request, and the locked case still refuses configuration writes. Product and disclosure policy are unchanged.

| Reviewed profile | Exact scope |
| --- | --- |
| EN/light desktop 1024×768 | [Workspace](./captures/en-light-1024-workspace.png) · [Locked environment](./captures/en-light-1024-locked.png) |
| EN/light desktop 1440×900, adjacent open file | [Locked with draft](./captures/en-light-1440-locked.png) |
| FR/dark desktop 1440×900, adjacent open file | [Locked with draft](./captures/fr-dark-1440-locked.png) |
| EN/dark phone width 390×844 | [Locked with draft](./captures/en-dark-390-locked.png) · [Reduced viewport](./captures/en-dark-390-reduced.png) |
| FR/light phone width 320×640 | [Locked with draft](./captures/fr-light-320-locked.png) · [Reduced viewport](./captures/fr-light-320-reduced.png) |

In desktop captures, the explicit model scope is readable and the editor remains visible. In the 1024 px captures, the outer summary's bottom focus outline touches or crosses the next inline scope text; this test-only change does not fix that presentation detail. FR at 320 scrolls the controls to reveal the explanation. The bilingual profiles come from the separate existing Defaults owner; its emulated keyboard resize is not a physical keyboard, AT, native zoom or all-layout claim.

## Verification

- Exact summary-only overlay **0/2**; layout probe **0/1** with the same focus assertion. Narrow overlay and settled overlay each **2/2**, separately. Original logs, reports and exits remain in `receipts/`.
- Intermediate `1645dff7`: the first freeze shell refused `&;` (exit 2, no command admitted); corrected freeze reached a successful Web build but `.docker/test-build.test.mjs` ended with six passes and one file-level failure at 10,002.500883 ms, no more specific reported cause. `make typecheck` exited 2 before type admission. The retained candidate has different test source and a fresh build; it does not repair that earlier command.
- Frozen `ea906072`: **32/32** in the complete standard Chat file and **8/8** separate EN/FR Defaults scope/keyboard profiles; both use intercepted APIs. Build/types exit 0. [1,426 emitted paths](./receipts/ea906072-native-assets.txt) match `d6d197bf`, including all 140 Web files and its 184,319 B eager bundle. [Container exits](./receipts/container-states.txt) and compressed reports are independent of historical failed invocations.

Freeze via `git archive` and `tar --touch`; stage offline `build-inputs/plantuml.jar` SHA-256 `71972b58fe9208a78bbed614c806042b8404ca5f24022581d986bd9a1cc9463e`, then `make typecheck IMAGE_TYPECHECK=ai-harness:v013-ea906072 PLANTUML_OFFLINE=1`. [Runner](./run.sh), one worker and zero retries: `bash run.sh ea906072 chat` and `bash run.sh ea906072 defaults`. The early overlays were copied into the earlier image and used the original standard host and selectors. [Checksums](./SHA256SUMS) bind this lot. No snapshot update, global qualification or promotion.

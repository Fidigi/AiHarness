# Command palette selection and focus in forced colors — 2026-12-13

**VIS-10 remains PARTIAL.** Retained candidate `efd24e160539c6820232219e84eecbcd9e6a17b9`. In the lazy `command-palette.css`, the selected option gets a forced-colors-only 3 px inline-start `ButtonText` edge. The search field keeps the shared `Highlight` focus ring, inset so the dialog's overflow does not clip it. No selection, shortcut, focus ownership, search authority or terminal execution logic changed.

The existing selector keyboard and axe cases covered focus/return but not the visible selected option under forced colors while search still has keyboard focus. The new cases filter to two synthetic sessions, use ArrowDown, verify `aria-selected` transfers, check the selected/neighbor border widths and search focus, then Escape to the same composer with its literal draft and unchanged address. No model-turn POST. The predecessor `254c9f8b` image with only the test overlay failed all four at 0 px instead of 3 px after the selected state had already moved. The prior clipped ring showed mainly its bottom edge.

| Profile at 844 px high | Before | After |
| --- | --- | --- |
| EN light desktop 1440 | [Capture](./before/en-1440.png) | [Capture](./after/en-1440.png) |
| FR dark desktop 1440 | [Capture](./before/fr-1440.png) | [Capture](./after/fr-1440.png) |
| FR light narrow 320 | [Capture](./before/fr-320.png) | [Capture](./after/fr-320.png) |
| EN dark narrow 390 | [Capture](./before/en-390.png) | [Capture](./after/en-390.png) |

The keyboard profiles use viewport widths, not physical phones or coarse-pointer focus. Light/dark are app preferences; Chromium supplied the same light forced system palette here. All four reviewed images show the second option's edge and the independent field ring. No OS contrast-theme matrix, headed screen-reader announcement or activation/long-list scroll behavior claim.

Frozen `git archive` + `tar --touch`; offline `build-inputs/plantuml.jar` SHA-256 `71972b58fe9208a78bbed614c806042b8404ca5f24022581d986bd9a1cc9463e`. First CSS proposal `a6b186a0` was rejected at **184,326 / 184,320 B** eager during the Web build. The retained build reuses the shared ring and measures **184,308 / 184,320 B** with 49 JS chunks using the unchanged budget script. The [image ID](./receipts/image.txt) and [budget receipt](./receipts/budget.txt) identify that output. Frozen `make typecheck IMAGE_TYPECHECK=ai-harness:v013-efd24e16 PLANTUML_OFFLINE=1` built the image, then exited 2 after the Core TypeScript subprocess signaled `SIGSEGV` in the subsequent typecheck step. A separate direct `npm run typecheck` on the same image, network-none, passed; the Make failure remains recorded and no native cause was established.

[Direct browser runner](./run.sh): **6/6** focused cases (four forced colors and two existing shortcuts), **6/6** ordinary EN palette gallery (desktop/tablet/phone both themes, unchanged references/tolerance), and **1/1** separate light/dark axe and Tab/Escape focus case. **20/20** Web keyboard/Escape owner tests via Vitest on the same image, `--maxWorkers=1` and network-none. Intercepted API browser evidence, not Server permissions, a combined journey, a full-suite pass or fresh Pi Web pairs. Separate logs and known exits are in `receipts/`.

# Declarative extension form gallery: focus, literals and labels — 2026-12-13

**Bounded QA-01 / EXT-01 evidence.** Test-only candidate `d72c3b0be3de573d88607af9629b992c2d04794d`. The existing English gallery asserted that the intercepted approval form opened and compared pixels. All six old comparisons already passed on `23b08877`. The extended scenario checks the exact Target field value (`staging`) and initial focus, the untouched empty optional note, the literal yellow ANSI span, both named footer buttons fully in viewport, and no document-width overflow. The same fixture now adds French desktop dark and 320 px phone-width light review, with localized Annuler/Valider but no translation of the fixture author's form text or output.

| Viewport | Light | Dark |
| --- | --- | --- |
| EN desktop 1440×900 | [Capture](./captures/extension-interaction-desktop-light.png) | [Capture](./captures/extension-interaction-desktop-dark.png) |
| EN tablet 820×1180 | [Capture](./captures/extension-interaction-tablet-light.png) | [Capture](./captures/extension-interaction-tablet-dark.png) |
| EN phone width 390×844 | [Capture](./captures/extension-interaction-mobile-light.png) | [Capture](./captures/extension-interaction-mobile-dark.png) |
| FR desktop 1440×900 / phone width 320×844 | [Phone](./captures/extension-interaction-fr-mobile-light.png) | [Desktop](./captures/extension-interaction-fr-desktop-dark.png) |

Reviewed the eight captures: the focus outline surrounds the Target field, the ANSI text stays readable in light and dark, and both footer actions remain visible, including at 320 px. The buttons are visually small in this fine-pointer fixture; a phone-shaped viewport does not qualify coarse-pointer targets or a physical keyboard. The background transcript/process content is deliberately blurred and does not qualify process-output readability. No form action is invoked. Separate [native installed questionnaire](../2026-12-12-installed-tool-questionnaire/README.md) and [coarse-pointer interaction](../2026-12-12-interaction-owner/README.md) evidence remains in its original scope. No deployment, live model, package admission, AT speech or equivalent Pi Web claim.

## Verification

- Existing standard-host selector on `23b08877`: **6/6**, no updates. Spec-only overlay: **8/8**. Frozen candidate: **8/8** (six unchanged English comparisons at the original 0.02 tolerance, two additional semantic/capture cases without French references), one Chromium worker, zero retries, intercepted API. No failed test command in this lot; the earlier dedicated Family failure remains separate. Logs, exits and reports are in `receipts/`.
- Freeze `git archive` + `tar --touch`; stage offline `build-inputs/plantuml.jar` SHA-256 `71972b58fe9208a78bbed614c806042b8404ca5f24022581d986bd9a1cc9463e`. `make typecheck IMAGE_TYPECHECK=ai-harness:v013-d72c3b0b PLANTUML_OFFLINE=1` passes image build and types. [Image ID](./receipts/d72c3b0b-image.txt), [140 Web dist entries](./receipts/d72c3b0b-web-assets.txt) byte-identical to `23b08877` (same 184,309 B eager output). [Focused runner](./run.sh), isolated test network, no real accounts.

No product, snapshot, mask, admission or policy change. The full gallery, native command/response exchange on this candidate, fresh Pi Web pairs and aggregate qualification are not part of this lot. QA-01 and EXT-01 remain PARTIAL.

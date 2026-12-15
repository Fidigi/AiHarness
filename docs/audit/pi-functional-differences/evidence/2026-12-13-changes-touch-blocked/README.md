# Coarse Changes-row targets: baseline failure and bundle blocker

**VIS-09 / VIS-10 / QA-01 diagnostic, not a retained fix.** The [Changes-name candidate](../2026-12-13-changes-mention-focus/README.md) `6b5f773c706d255a1ae42d537212e1f996eb5073`, image `sha256:a67d52e6ef060d2973bd0146e90f0854ff84a072d178e9303554c57b9e4785df`, supplies the emitted Web. The existing touch test covers Files controls, not Changes. The [test-only overlay](./receipts/test-overlay.diff) opens Changes in two 844px-high Chromium phone-shaped profiles on the internal bridge, with a synthetic modified `docs/notes.txt` and a Unicode draft. It first checks visibility, `(pointer: coarse)` and a full viewport intersection, then requires at least 44 CSS px in both dimensions. **0/2**: the first (Diff) button measures **19 CSS px** in its smaller dimension on both profiles. The later exact edge-tap checks, including independent mention staging and unchanged network writes, are not reached. The smaller adjacent `@` is visible in the reviewed frames, not measured by this stopped assertion.

| Profile | Before |
| --- | --- |
| EN/dark 390×844 | [Changes](./captures/en-390-dark.png) |
| FR/light 320×844 | [Modifications](./captures/fr-320-light.png) |

## Candidate-local Web build probes

Each proposal touches only the coarse media rule, uses the emitted candidate image and its installed dependencies, and runs `npm run build --workspace @ai-harness/web` in `/app` with `--network none`. It stops at the original 184,320 B eager gzip cap; no proposal reaches an admitted browser or typecheck phase. These are isolated Web overlays, not frozen accepted packages.

| CSS overlay | Eager gzip | Build |
| --- | ---: | --- |
| [44px + flex row and gap](./receipts/coarse.diff) | 184,333 B | [exit 1](./receipts/coarse.state) |
| [44px + flex row without gap](./receipts/no-gap.diff) | 184,327 B | [exit 1](./receipts/no-gap.state) |
| [44px only](./receipts/minimum.diff) | 184,327 B | [exit 1](./receipts/minimum.state) |
| [Shared file-tree selector only](./receipts/shared-target.diff) | 184,326 B | [exit 1](./receipts/shared-target.state) |
| [Shared selector and flex row](./receipts/shared-row.diff) | 184,328 B | [exit 1](./receipts/shared-row.state) |

Replay the [browser failure](./receipts/before.log.gz) by applying only the test diff with `git apply --unidiff-zero` to the frozen sources and adding [changes-touch.config.ts](./changes-touch.config.ts) in `/app/e2e`, then run `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test e2e/files.spec.ts --config=e2e/changes-touch.config.ts --grep 'Changes touch targets' --workers=1 --retries=0 --reporter=list,json`. Replay the build probes by applying each patch independently to the original CSS, not cumulatively. [Checksums and retained receipts](./SHA256SUMS).

Neither product nor failing test is retained in its owner. No change to references, trust, draft policy, or status. This measures emulated geometry, not physical-device touch or equivalent Pi Web behavior. The exact unresolved issue is the 44px coarse Diff target at 320/390px with an adjacent mention under the unchanged budget.

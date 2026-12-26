# Title result duplication and separator: bundle blocker

**Bounded VIS-10 / QA-01 diagnostic, not a retained fix.** The [fresh title-search pairs](../2026-12-13-fresh-title-search-pairs/README.md) show that AiHarness renders a title-only match twice and gives the path/date separator its own line. The native Server's exact title result has `field: 'title'` and `excerpt` equal to `title`; a `field: 'content'` result separately has a message ID and real excerpt. They must retain their distinct links and capabilities.

The [test-only overlay](./receipts/test-overlay.diff) extends the existing Sidebar target fixture on frozen `79e8dd6e` (image `sha256:ee0908bf75ce0faa5597214b83e3ac9f0c0b18445e8888359e1edbc69a7e4f98`) with both DTOs for the same synthetic session. It verifies the title link without a hash and the content link with its exact `#exact-entry` anchor. **0/4**: the first new highlight assertion cannot find `strong mark`; the highlight is in the duplicate excerpt below the title. The later excerpt/metadata assertions are not reached. The reviewed frames show the duplicate highlighted title only on the first row, the real excerpt with `été` on the second, and the isolated separator on both.

- Desktop: [EN/light 1440×844](./captures/en-1440-light.png), [FR/dark 1440×844](./captures/fr-1440-dark.png).
- Phone: [EN/dark 390×844](./captures/en-390-dark.png), [FR/light 320×844](./captures/fr-320-light.png).

## Localized build probes under the unchanged budget

| Overlay (apply each independently) | Eager gzip | Build |
| --- | ---: | --- |
| [Highlight title rather than duplicating it](./receipts/probe.diff) and [time keeps its own line](./receipts/probe-css.diff) | 184,324 B | [exit 1](./receipts/probe.state) |
| [Separate path and date with existing `small` styling, no new CSS](./receipts/small-probe.diff) | 184,327 B | [exit 1](./receipts/small-probe.state) |
| [One match renderer for `strong` or `span`, separate path/date](./receipts/one-match.diff) | 184,324 B | [exit 1](./receipts/one-match.state) |
| [Title change only](./receipts/title-only.diff) | 184,326 B | [exit 1](./receipts/title-only.state) |
| [Path/date separator only](./receipts/metadata-only.diff) | 184,330 B | [exit 1](./receipts/metadata-only.state) |

All proposals stop at **184,320 B** under `npm run build --workspace @ai-harness/web` in the exact disposable candidate image with `--network none`. These are candidate-local source overlays, not frozen accepted packages. No modified browser, build-test or typecheck qualification; no product or test changes retained. Do not trade away the full cwd, date, exact anchor, normal peripheral list or search scope to reach a height target.

Replay the [browser failure](./receipts/before.log.gz) by applying only the zero-context test diff with `git apply --unidiff-zero` to the frozen sources, then copying the modified spec and [config](./search-row.config.ts) into `/app/e2e`. On the internal bridge use `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test e2e/sessions.spec.ts --config=e2e/search-row.config.ts --grep 'Sidebar search targets' --workers=1 --retries=0 --reporter=list,json`. This intercepted presentation reproduction does not replace the real paired title search or qualify scope, no new status changes. [Checksums and retained receipts](./SHA256SUMS).

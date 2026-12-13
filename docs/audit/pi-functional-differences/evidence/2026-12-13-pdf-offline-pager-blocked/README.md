# Isolate offline PDF pager clipping

**Bounded VIS-09 / VIS-10 / QA-01 diagnostic, not a retained fix.** Emitted `6b5f773c706d255a1ae42d537212e1f996eb5073`, image `sha256:a67d52e6ef060d2973bd0146e90f0854ff84a072d178e9303554c57b9e4785df`. The [earlier owner](../2026-12-13-native-file-preview-owner/README.md) recorded `buttons: [false, false]` under `--network none`, but the predicate combined clipping and center hits. This diagnostic separates them without changing any assertion, reference, fixture trust or offline action policy.

At **390×640**, after revealing real PDF page-one text and scrolling the existing reader:

| Transport and overlay | Browser state, reader scrollTop | Reader / pager / notice block interval (CSS px) | Button-center hits |
| --- | --- | --- | --- |
| Internal bridge, [geometry only](./receipts/probe.diff) | `navigator.onLine=true`, 228 | 422.203125–579 / 422.203125–466.203125 sticky / no notice | 2/2 own buttons in both profiles |
| `--network none`, same overlay | `navigator.onLine=false`, 256 | 401.96875–530.8125 / 157.15625–201.15625 static / 591.8125–640 | Neither belongs to its button. They hit visible Explorer file-name/mention controls, not the notice. |
| `--network none`, [injected sticky CSS](./receipts/sticky-probe.diff) | `navigator.onLine=false`, 256 | 401.96875–530.8125 / 401.96875–445.96875 sticky / 591.8125–640 | 2/2 own buttons in both profiles |

The notice is below the clipped reader, not over the pager. The current CSS explicitly disables sticky pagination when the direct `.pwa-status` child is present. In the injected CSS diagnostic, the notice stays put; the summary is 452.671875–496.671875 and its extracted text 501.671875–519.671875. The full existing 390px geometry assertion, subsequent 320px single-row, size and focus-outline assertions, and page navigation all complete. This does not measure a physical tap or prove reachability at every width/dock/maximize/keyboard combination.

| Reviewed phone profile | Internal 390×640 | Offline before 390×640 | CSS diagnostic offline 320×640 |
| --- | --- | --- | --- |
| EN/dark | [PNG](./captures/en-dark-390-internal.png) | [PNG](./captures/en-dark-390-offline.png) | [PNG](./captures/en-dark-390-sticky-320.png) |
| FR/light | [PNG](./captures/fr-light-390-internal.png) | [PNG](./captures/fr-light-390-offline.png) | [PNG](./captures/fr-light-390-sticky-320.png) |

**Separate outcomes:** Internal bridge **2/2** full native phone cases. Network-none geometry only **0/2** at the original 390px pager assertion. Network-none sticky overlay **0/2** later at the unchanged file-preview reference, received 389×462 vs 389×490 (12,135 EN and 2,341 FR differing pixels). The CSS was added to the page only for diagnosis. Its [source candidate-local build probe](./receipts/sticky-build.diff) stops at **184,326 > 184,320 eager gzip B**, exit 1; no admitted browser/Make/typecheck qualification. No product or test changes retained.

Replay in the frozen test image, one worker and zero retries, with `--init --shm-size=1g -e CI=1`; use `--network aih-v013-composer-2057` or `--network none` as listed. Apply one test overlay at a time with `git apply --unidiff-zero` to the frozen sources and copy its `e2e/file-previews-live.spec.ts` into the disposable container. Execute `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test e2e/file-previews-live.spec.ts --grep '/390' --workers=1 --retries=0 --reporter=list,json`. The source build probe applies just the CSS diff and runs `npm run build --workspace @ai-harness/web`. Fresh desktop coverage is intentionally not claimed; see the [ordinary/full native owner](../2026-12-13-pdf-disclosure-focus/README.md) for the prior outline change. [Checksums and receipts](./SHA256SUMS).

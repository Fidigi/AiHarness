# Emitted Server / Web file-preview owner on the virtual-history candidate

**Bounded QA-01 / VIS-05 / VIS-07 / VIS-09 / VIS-10 witness.** Frozen `38b31dee362b8b4f1d5666086631ae64f47e9172`, image `sha256:1a11f98be03fdad925dab716d3c81b4716712e2e5a36f0a7921b094957c8b4f5`. The entire `e2e/file-previews-live.spec.ts` passes **4/4**, exit 0 on the internal Docker bridge. One Chromium worker, zero retries, unchanged references and tolerances. The independent [historical exit 134](../2026-12-13-explorer-current-forced-colors/README.md#verification) on `43b3edba` never reached a browser case; this does not diagnose or erase it.

Each profile starts an emitted Server instance using synthetic local credentials, static Web, a disposable Git repository and prepared documents. Trust and writes use the existing fixture's explicit admission. No real account, vendor call, application API interception or permissions change. Asset refusal branches deliberately intercept a worker request as defined by the spec. The checked flow includes inert CSV/TSV and DOCX text, bounded PDF and extracted text/pager, a sanitized bad-DOCX error, canonical reread, exact download bytes, real reject/rename collision handling, and Git diff. The additional desktop paths exercise failure fallback, document parsing, exact file highlighting and separate worktree restoration under their existing fixture conditions. This is a whole existing file, not whole-product or native PTY qualification.

## Reviewed frames

- Desktop 1280×900: [EN/light page 2](./captures/en-light-1280-page-2.png) and [FR/dark page 2](./captures/fr-dark-1280-page-2.png) show the selected file across tree and reader, text below the PDF area, and focus on the last-page Next button. The FR capture has no visible glyphs in the canvas despite extracted text and completed navigation; the report does not qualify every painted PDF frame.
- Phone width 390: [EN/dark page 2](./captures/en-dark-390-page-2.png) and [FR/light page 2](./captures/fr-light-390-page-2.png); the FR canvas again does not show glyphs in that frame. At 640 px height under coarse input emulation, the pager and open text share the post-scroll reader at [EN 390](./captures/en-dark-390-scrolled.png), [FR 390](./captures/fr-light-390-scrolled.png), [EN 320](./captures/en-dark-390-reflow-320.png) and [FR 320](./captures/fr-light-390-reflow-320.png). The pager controls are visible with their intended order; the focused disclosure outline still meets/overlaps the text line below. No broader outline clearance, physical-device, actual screen-reader or offline-intersection claim.

## Keep the network-none result separate

The first command on the same image with `--network none` **reaches all four cases and fails 0/4**, exit 1. Its desktop image changes are concentrated at the explicit offline notice and footer (EN/light **7,882** pixels, FR/dark **2,686** pixels). The two reduced phone checks get `text: true, buttons: [false, false]` with an offline notice visible. The test did not record navigator state or separately measure hit point versus clipping in those failed checks; the true online geometry is not proof of offline pager reachability. [EN/dark offline phone](./offline/en-dark-390-pager.png) · [FR/light offline phone](./offline/fr-light-390-pager.png) · [EN desktop diff](./offline/file-previews-en-light-1280-diff.png) · [FR desktop diff](./offline/file-previews-fr-dark-1280-diff.png). The network-only change changes the fixture's presentation state; no rerun with identical inputs or baseline update. Both reports and console streams remain separate.

## Replay

Use the [frozen build and pinned offline PlantUML instructions](../2026-12-13-virtual-anchor-wheel/README.md#replay). In a fresh repository test container on the [internal bridge](./receipts/network.txt), use `--init --shm-size=1g -e CI=1 -e PLAYWRIGHT_JSON_OUTPUT_NAME=/app/test-results/file-previews.json`, no published ports or host mounts. From `/app` run:

```sh
node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test e2e/file-previews-live.spec.ts \
  --workers=1 --retries=0 --reporter=list,json
```

[Case accounting](./receipts/verification.txt) · [passing report](./receipts/online.json.gz) · [failed report](./receipts/offline.json.gz) · [checksums](./SHA256SUMS). This is a focused standard-config invocation, not the canonical `make test-e2e` standard gate; no criterion promotion or aggregate claim.

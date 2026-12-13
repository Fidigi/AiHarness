# Staged history edits: reconcile four reviewed composer references

**Bounded QA-01 / VIS-03 / VIS-10 witness.** Frozen `a66b712ff9c0c98faab8f9edfead4e9a5217c802` changes exactly four `e2e/sessions.spec.ts-snapshots/history-edit-*-chromium-linux.png` references. No product, test body, mask, tolerance or authority edit. `make build-test` passes with the pinned offline PlantUML; all [1,426 emitted Web/Core/Server paths and hashes](./receipts/assets-comparison.txt) match `056b2742`.

The [earlier standard run and predecessor control](../2026-12-13-map-entry-locale/README.md#separate-whole-file-blocker) fail all four at the staged-editor checkpoint. A separate emitted-Web command on `056b2742` also fails **0/4**: desktop **1000×192 → 1000×207**, phone **390×166 → 390×169**. Dark/light pixel differences are 31,661/16,425 desktop and 7,199/6,086 phone. The four emitted actuals exactly match the prior independently observed standard actual PNGs. The [original emitted failure](./receipts/emitted.json.gz) stays failed; no snapshots were generated or updated during that command.

## Review and disposition

Review compares the previous [desktop dark](./previous/history-edit-desktop-dark.png), [desktop light](./previous/history-edit-desktop-light.png), [phone dark](./previous/history-edit-mobile-dark.png), and [phone light](./previous/history-edit-mobile-light.png) to the exact actuals retained at the candidate. The new composer aligns to its narrower reading column, groups source labels under Sources and defaults on desktop and shows the labelled More controls on phone. The warning that a branch is made only on Send, the saved question and its focus ring, Cancel and Send remain legible. These images show staging, not dispatch of the staged edit or creation of a separate conversation.

A [disposable diagnostic](./receipts/diagnostic.json.gz) admits just those four reviewed bytes before container start; all **4/4** then complete the unchanged flow. The [separate frozen no-update replay](./receipts/frozen-emitted.json.gz) also passes **4/4**, not just the snapshot checkpoint. Assertions include axe, focused staged question, no fork during staging, exact draft/focus restoration on Cancel, and one explicit subsequent Send while changing thinking produces no Stop or Queue. The transport is synthetic/intercepted. This does not requalify the emitted Server, virtual history scroll or Sidebar reveal.

The [full frozen standard file](./receipts/frozen-standard.json.gz) is **43/45, exit 1**: all four Edit cases and all six map cases pass, while the exact Sidebar row still has ratio 0 and the virtual-history anchor expects `scroll-session-message-49` but stores `scroll-session-message-74`, both at 5,000 ms. This is not a successful standard owner and does not erase the earlier 39/45. The two failures were left unchanged.

The [FR capture overlay](./receipts/fr-review.diff) separately passes **2/2** on the byte-equivalent `056b2742` Web image. [FR/dark desktop](./captures/fr-desktop-dark.png) and [FR/light 390](./captures/fr-mobile-light.png) show the localized warning and Cancel, the unmodified English saved question, and visible focus. The longer French warning wraps on phone and Cancel moves onto its own row without covering the editor. The overlay captures only; it is not a new reference comparison or touch/AT/OS-keyboard qualification. The EN 390 gate uses a phone-shaped fine-pointer viewport.

## Replay

Freeze by `git archive a66b712f`, `tar --touch`, and stage the [same offline PlantUML](../2026-12-13-canonical-title-settled/README.md#replay). Run `make build-test IMAGE_TEST=ai-harness:v013-a66b712f PLANTUML_OFFLINE=1` in the archive. With the internal Docker bridge, `--init --shm-size=1g -e CI=1`, copy [map-touch.config.ts](./map-touch.config.ts) to `/app/e2e/map-touch.config.ts` before start. In `/app` run:

```sh
node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test e2e/sessions.spec.ts \
  --config=e2e/map-touch.config.ts --workers=1 --retries=0 --reporter=list,json \
  --grep 'stages history edits without side effects'
```

[Checksums](./SHA256SUMS). This only reconciles the four historical-edit snapshots and their owning browser path. No criterion promotion or whole-product qualification.

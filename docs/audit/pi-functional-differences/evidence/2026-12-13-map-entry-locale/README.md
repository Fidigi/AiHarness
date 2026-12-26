# Conversation map: localized entry names without changing history navigation

**Bounded VIS-10 / QA-01 evidence.** Frozen candidate `056b2742a841b7679014ba8ff87c3ca8f0710c02`, image `sha256:6d455761629cb43fb81af193c08445c05661b63edc1ac9fa27c12172666ba8e9`. The lazy `ConversationMinimap` reuses transcript locale keys. Ordinary button names now start with the actual role label (`You`/`Vous`, `Assistant`); tool-call/result buttons expose the same localized label visually and as their accessible name, without relabelling the literal tool identifier. A nameless tool still exposes its call/result type. No API, history selection, paging, dispatch, or authority change.

The existing six-profile `Conversation map targets` case already tested history navigation, Close, Latest and download reachability. It now seeds a saved call/result and asserts exact names and literal `review_notes` in EN/FR before exercising the same anchor, Latest and independent scrollers. The [predecessor overlay](./receipts/before-test-overlay.diff) on `328e5339` fails **0/6** at the first new assertion (`user:` instead of `You:`/`Vous:`); its result does not measure subsequent assertions. Frozen, with only the preview config copied in, **6/6 map cases plus 6/6 unchanged minimap gallery comparisons** on emitted static Web, intercepted APIs, one worker and zero retries. No baseline update. Offline `make typecheck` and `make build-test` exit 0. The unchanged eager cap is 184,320 bytes; exact measurement is **184,313 B / 49 chunks**, versus **184,319 B** on the predecessor. Although the map is lazy, the entry hash changes too; no byte-identity claim.

## Reviewed states

A [separate capture overlay](./receipts/capture-overlay.diff) on the same image reveals both exact tool rows in the map scroller, verifies viewport containment and nontruncation, and restores the scroller before the existing assertions. **6/6**; this is visualization, not the no-overlay browser result. Reviewed desktop [EN/light](./captures/en-1440-light.png) and [FR/dark](./captures/fr-1440-dark.png), phone [EN/dark 390](./captures/en-390-dark.png) and [FR/light 320](./captures/fr-320-light.png), and tablet [EN/dark](./captures/en-820-dark.png) and [FR/light](./captures/fr-820-light.png), both 820 px. The call/result labels and both footer actions remain readable. The existing focus hint still overlaps part of the tablet map title; the capture does not qualify that presentation. Phone frames are emulated. The ordinary role prefix is deliberately visually hidden, and the assertions concern accessible names, not headed AT or spoken output.

## Separate whole-file blocker

The full standard `e2e/sessions.spec.ts` run is **39/45**, not green. All six map cases pass there. On the unchanged predecessor image, separate targeted controls reproduce the six failures:

- **Four history-edit screenshots:** desktop grows from 1000×192 to 1000×207, phone from 390×166 to 390×169. Each [actual PNG is byte-identical across the two images](./receipts/neighbor-image-comparison.txt); no references were refreshed and no tolerance changed. Representative actuals: [desktop/dark](./captures/history-edit-desktop-dark-actual.png), [phone/light](./captures/history-edit-mobile-light-actual.png).
- **Deep-linked current Sidebar row:** `library-178` exists with `aria-current="page"`, but viewport ratio stays **0** for 5,000 ms on both commands.
- **Virtual history position before navigation:** the stored anchor differs from the measured scroll anchor after 5,000 ms (`48` expected, `76` stored on `056b2742`; `49` expected, `74` stored on `328e5339` in the focused control). No diagnosis of the mismatch or qualification of position restoration.

Keep the original [candidate whole-file report](./receipts/sessions-owner.json.gz), [four-case screenshot control](./receipts/neighbor-control.json.gz) and [two-case navigation control](./receipts/navigation-control.json.gz) separate. Failure traces remain in the corresponding disposable container output; no claim that focused successes repair the standard owner.

## Replay

Freeze by `git archive 056b2742` and `tar --touch`; stage the [pinned offline PlantUML](../2026-12-13-canonical-title-settled/README.md#replay). In that archive run `make typecheck IMAGE_TYPECHECK=ai-harness:v013-056b2742 PLANTUML_OFFLINE=1` then `make build-test IMAGE_TEST=ai-harness:v013-056b2742 PLANTUML_OFFLINE=1`. For emitted checks, copy [map-touch.config.ts](./map-touch.config.ts) to `/app/e2e/map-touch.config.ts` before container start. On the isolated repository Docker bridge with `--init --shm-size=1g -e CI=1`, run from `/app`:

```sh
node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test \
  --config=e2e/map-touch.config.ts --workers=1 --retries=0 --reporter=list,json \
  --grep 'Conversation map targets|garde la mini-carte et les fenêtres lisibles'
```

The standard owner instead passes `e2e/sessions.spec.ts` in place of `--config=...` and runs it unfiltered. For the predecessor target overlay, apply only the test patch and select `Conversation map targets`; for the two predecessor controls use unmodified specs with `--grep 'stages history edits without side effects'` or `--grep 'bounds checkout rows|restaure la position de lecture virtualisée'`. [Checksums](./SHA256SUMS). No criterion promotion or whole-product qualification.

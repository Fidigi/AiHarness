# Refuse an obsolete key without retiring the installed component

**Bounded EXT-01 / QA-01 witness.** Frozen test commit `79e8dd6e093bc917daffeb49131307243a36e50a`, image `sha256:ee0908bf75ce0faa5597214b83e3ac9f0c0b18445e8888359e1edbc69a7e4f98`. This extends the [installed command's exact Cancel journey](../2026-12-12-component-cancel-target/README.md) in `e2e/interaction-live-boundary.spec.ts`, on the emitted Server and static Web. The HTTP source owner already covers stale ordinary input; the installed browser journey previously did not reconcile that refusal with the visible, still-cancellable current component.

1. The existing native idle command opens a blocking component, reload restores it, and an explicit resize advances the same frame to 100 columns. The disposable test client sends `keys: ['j']` to that exact ID with the pre-resize revision. The Server returns **409 `STALE_TERMINAL_COMPONENT_INPUT`**. A fresh exact session snapshot contains the unchanged resized frame (including ID, dimensions, output and revision) and no model run. The extension's key/disposal trace is byte-identical before and after the refused request, and the actual dialog still shows `HEADLESS_COMPONENT 0 WIDTH 100`.
2. The real browser's named Cancel/Annuler sends only the **current** revision and `cancelled: true` to this component. It gets HTTP 200 and the original command's exact `cancelled` result. The preserved desktop focus and coarse phone no-automatic-editor-focus checks still pass, with the original URL and Unicode draft. Final owner checks retain no model dispatch, no journal messages and the existing disposal count.

| Reviewed profile | Current frame after refusal | Returned draft after actual Cancel |
| --- | --- | --- |
| EN dark 1440×900, desktop keyboard | [PNG](./captures/en-dark-1440-target.png) | [PNG](./captures/en-dark-1440-return.png) |
| FR light 390×844, coarse-pointer activation | [PNG](./captures/fr-light-390-target.png) | [PNG](./captures/fr-light-390-return.png) |

The frames show the literal author output and unchanged counter, not a browser-styled stale-error alert: this negative request is made by the test client, not forwarded by the Web keyboard. The network-none loopback fixture shows the expected offline notice. The explicit cancellation contract is separate: the existing owner still permits safe cleanup of the same admitted ID after a frame update. This lot does not redefine or newly test stale **Cancel**, introduce retries or mutate trust.

## Verification

- [Pre-freeze test overlay](./receipts/overlay.json.gz) on `cb56676f`: **2/2** installed cases. [Frozen entire emitted browser owner](./receipts/browser.json.gz): **6/6**, both named installed profiles plus the existing declaration/collision/non-package cases, one worker and zero retries.
- [Separate source owners](./receipts/owner.log.gz): **60/60** (36 HTTP, 17 Core, 7 Web locale). [Build](./receipts/build.exit) and [types](./receipts/typecheck.exit) exit 0 with pinned offline PlantUML. All **1,426** [emitted asset path/hash pairs](./receipts/asset-comparison.txt) match `cb56676f`; no product, fixture quota, baseline or budget change.
- Replay the [runner](./run.sh) with `archive/` from `git archive 79e8dd6e` and `tar --touch`; stage the [pinned PlantUML](./receipts/plantuml.txt). The [emitted host config](./component-package.config.ts) is copied before starting the private `--network none` loopback browser. [Checksums](./SHA256SUMS).

No new CLI, physical-device, AT-speech, executable browser code or nonblocking Web extension-panel qualification. EXT-01 and QA-01 remain PARTIAL.

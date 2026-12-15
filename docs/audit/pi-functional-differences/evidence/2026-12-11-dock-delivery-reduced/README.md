# Docked follow-ups settle while the phone viewport stays reduced

**Scope:** VIS-03, VIS-04, VIS-05, VIS-09, VIS-10 and QA-01 remain PARTIAL. Test-only candidate `c5a527554f4b9f0ab3ac17266f4276d5a31ff5f8`. No product, golden, queue or connection policy change.

[Existing reduced-viewport actions](../2026-12-11-dock-keyboard-clear-visible/README.md) verified Recall, Clear and targeted Stop, not normal delivery. The [native conversation scenario](../../../../../e2e/conversation-live.spec.ts) admits two follow-ups first, then supplies a controlled `visualViewport` of 505 px with 16 px offset in Chromium at FR/light 390 × 844. The original model and its queued work complete while this viewport stays reduced. At both dequeue boundaries and final settlement the same focused unsent draft fits the reduced bounds and receives center hit testing. Three separately gated loopback calls receive the exact prompts in order; the original run finishes with empty queues, and the DOM and canonical journal converge on the same three ordered user/assistant pairs. The only browser run or command writes are the two initial queue POSTs. Restoring viewport signals reveals the original xterm and PTY with the draft above the dock, without navigation, an extra run/command write or focus loss.

| FR/light 390 × 844 step | Capture |
| --- | --- |
| Both pending | [PNG](./captures/fr-light-390-two-pending.png) |
| Second pending | [PNG](./captures/fr-light-390-one-pending.png) |
| Complete, reduced | [PNG](./captures/fr-light-390-completed.png) |
| Full viewport restored | [PNG](./captures/fr-light-390-restored.png) |

The relaxed viewport fully shows the terminal header again. The reduced captures do not contain native IME paint: only browser viewport signals are supplied. The DOM check is not an automatic scroll-to-tail guarantee, nor a claim about a mid-run user bubble, physical keyboard/touch, more than two queued items, or concurrent offline and reduced signals. Ordinary delivery on [FR/light phone](./captures/fr-light-390-control.png) and [EN/dark desktop](./captures/en-dark-1280-control.png) is kept separate, as is the [offline dequeue scenario](../2026-12-11-dock-dequeue-offline/README.md).

Pinned Pi Web `0.21.0` [light phone](../2026-12-06/pi-web/captures/mobile-light-history.png) and [dark desktop](../2026-12-06/pi-web/captures/desktop-dark-history.png) show the compact editor and reading column. The [active desktop reference](../2026-12-06/pi-web/workflows/parallel-runs-targeted-stop-both-running.png) shows dedicated running controls. None shows reduced-viewport queue drain with a real dock, so this is not matched runtime or keyboard parity.

## Replay

Freeze by `git archive` and `tar --touch`, copy pinned `build-inputs/plantuml.jar`, and run `make build-test IMAGE_TEST=ai-harness:v013-c5a52755 PLANTUML_OFFLINE=1`. The [runner](./run.sh) uses the [conversation](./settled.config.ts), [terminal](./terminal-dock.config.ts) and [visual](./written-files.config.ts) profiles with one worker and zero retries. The fixture uses an emitted Server, synthetic account/model, loopback transport and disposable trusted workspace with a real PTY. The [retained-image probe](./receipts/probe.exit) overlay on `4cbe458a` is separate.

Frozen image `sha256:6908e8f68690409f9ce02266ae47d0c50d283207e992cf84a5b0c1e61e7bbd39`: [build](./receipts/c5a52755-build.exit), [typecheck](./receipts/c5a52755-typecheck.exit), [two native PTY lifetimes](./receipts/c5a52755-native.exit), [nine selected Files asset cases](./receipts/c5a52755-assets.exit), [73 source/HTTP/runtime checks](./receipts/c5a52755-owners.exit), [13 terminal controls](./receipts/c5a52755-controls.exit) and [eight no-update visual controls](./receipts/c5a52755-visual.exit) passed. The [11-case conversation command](./receipts/c5a52755-models.log) stays failed: ten passes and one `worker process exited unexpectedly (code=null, signal=SIGSEGV)` on the reduced case, reported at 0 ms. A separate [same-image run of just the reduced case](./receipts/c5a52755-focused.log) passed with unchanged assertions; its four reduced journey captures do not replace the failed aggregate receipt. All [140 Web paths and SHA-256 digests](./receipts/web-manifest-comparison.txt) equal `4cbe458a`. [Checksums](./SHA256SUMS).

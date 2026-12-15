# Stop only the side run on phone after hiding the dock

VIS-05, VIS-09, PAR-03 and QA-01 remain PARTIAL. Test-only candidate `b66c52c7f3054d96bbf7cfc0be903aac862f581e`, frozen image `sha256:eee21ed4ac75d0fce59a96dec33dc354ff7ca19e35ee4659347072ddf75aca90`. The prior [phone fallback](../2026-12-11-phone-side-dock/README.md) kept the original PTY and both drafts but did not dispatch the side chat; the [desktop Stop lot](../2026-12-11-desktop-dock-side-stop/README.md) uses simultaneous visible panes and dock.

The extended [native conversation scenario](../../../../../e2e/conversation-live.spec.ts) keeps the original parent streaming on a deterministic loopback model endpoint in a disposable workspace. On phone, use the named terminal Hide before starting the side run. The dock xterm unmounts but a scoped list read shows the original PTY still running. The side editor and its distinct named Stop then fit and center-hit-test with the dock hidden; Stop has both dimensions at least 44 CSS px. Touch Send intentionally starts the side run and a single Stop tap stops that exact ID. The side follow-up draft and route stay intact. Escape from the side editor restores the original parent draft and its focus; reopening Terminal shows the same running PTY ID and cwd with a new xterm view. The parent run is still streaming and the browser made exactly two non-resize writes (one side start and one Stop of its run ID), with one model call per run. Both desktop controls retain the above-dock Stop and connected original xterm. This does not let the phone use both panes with the dock simultaneously visible, hide the dock *during* a live side run, or certify OS touch or IME behavior.

| Profile | Both model runs active | Only side stopped | Original terminal reopened |
| --- | --- | --- | --- |
| FR/light 320 × 640 | [PNG](./captures/fr-light-320-both-running.png) | [PNG](./captures/fr-light-320-side-stopped.png) | [PNG](./captures/fr-light-320-reopened.png) |
| EN/dark 390 × 844 | [PNG](./captures/en-dark-390-both-running.png) | [PNG](./captures/en-dark-390-side-stopped.png) | [PNG](./captures/en-dark-390-reopened.png) |
| FR/light 1280 × 900 | [PNG](./captures/fr-light-1280-both-running.png) | [PNG](./captures/fr-light-1280-side-stopped.png) | Dock stays mounted |
| EN/dark 1440 × 900 | [PNG](./captures/en-dark-1440-both-running.png) | [PNG](./captures/en-dark-1440-side-stopped.png) | Dock stays mounted |

Pinned Pi Web `0.21.0` (`2ca2638e95d3381ae7f4a6404a63b09f031be2f3`) shows an independent [side editor](../2026-12-06/pi-web/workflows/side-chat-draft-restoration-side-pane.png) and separately [targeted Stop during parallel work](../2026-12-06/pi-web/workflows/parallel-runs-targeted-stop-both-running.png). Neither combines that operation with a hidden dock and the original PTY. The native phone UI uses the foreground side editor and restores the terminal on the parent explicitly, without giving either pane new authority.

## Replay

Freeze by `git archive` and `tar --touch`; copy the pinned offline PlantUML jar and run `make build-test IMAGE_TEST=ai-harness:v013-b66c52c7 PLANTUML_OFFLINE=1`. The [runner](./run.sh) uses the [conversation](./settled.config.ts), [terminal](./terminal-dock.config.ts) and [visual](./written-files.config.ts) configs with one worker and zero retries.

The [test overlay on `90ff6ade`](./receipts/probe.log) has **3 passed / 1 failed**: both new phone cases and the FR desktop passed; the EN desktop worker exited with `SIGSEGV` at 0 ms. That [separate execution](./receipts/probe-container.txt) is not a green run.

The frozen [build](./receipts/b66c52c7-build.exit), [typecheck](./receipts/b66c52c7-typecheck.exit), [nine native conversation cases](./receipts/b66c52c7-models.log) (including both desktop and both phone Stop profiles), [75 owner cases](./receipts/b66c52c7-owners.exit), [two PTY lifetimes](./receipts/b66c52c7-native.exit), [nine Files asset](./receipts/b66c52c7-assets.exit) and [13 terminal-control](./receipts/b66c52c7-controls.exit) cases and [eight no-update visual](./receipts/b66c52c7-visual.exit) cases passed. All [140 Web paths and SHA-256 digests](./receipts/web-manifest-comparison.txt) equal `90ff6ade`. [Checksums](./SHA256SUMS).

# Download exact session history through Information with the keyboard

**Scope:** VIS-02, VIS-09, VIS-10 and QA-01 remain PARTIAL. Test-only candidate `5d3521baa57dcb894516fba160670082ee244735`. No product, golden, permissions or export-policy change.

The [previous panel replacement test](../2026-12-11-context-panel-replacement/README.md) inspected the export address without activating it. The [native conversation test](../../../../../e2e/conversation-live.spec.ts) now saves one synthetic user/assistant pair through the emitted Server and its loopback model. It opens Information with Enter (via More on phones), explicitly focuses the panel's Close button, then uses four Tab presses to reach the named download link. On FR/320 this increases Information's own scroll offset and brings the entire link into view. Enter produces one observed Chromium download from the exact session export URL. The suggested name is `Native-conversation.json`; the downloaded JSON contains the exact session ID, cwd and ordered user/assistant contents. No API mutation is observed after setup, no draft is dispatched, and the original model call count remains one. Focus stays on the link after downloading; Escape closes Information, returns focus to the appropriate toolbar invoker and leaves the exact draft and URL intact.

| Profile | Focused download link |
| --- | --- |
| FR/light 320 × 640 | [PNG](./captures/fr-320-light.png) |
| EN/dark 390 × 844 | [PNG](./captures/en-390-dark.png) |
| EN/light 1440 × 900 | [PNG](./captures/en-1440-light.png) |
| FR/dark 1440 × 900 | [PNG](./captures/fr-1440-dark.png) |

This qualifies traversal **within** Information, not Tab discovery of its launcher or initial Close focus, physical input or screen-reader speech. The journal is a two-message fixture, not a proof about large or opaque exports. The test counts observed download events, not HTTP requests hidden by Chromium's download path. The native HTTP privacy owner checks remain separate. Pinned Pi Web `0.21.0` (`2ca2638e95d3381ae7f4a6404a63b09f031be2f3`) shows Full history on [light desktop](../2026-12-06/pi-web/captures/desktop-light-history.png) and [dark desktop](../2026-12-06/pi-web/captures/desktop-dark-history.png) and compact controls on [light phone](../2026-12-06/pi-web/captures/mobile-light-history.png) and [dark phone](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png). None matches the focused Information download, so no export parity is claimed.

## Replay

Freeze by `git archive` and `tar --touch`, copy pinned `build-inputs/plantuml.jar`, and run `make build-test IMAGE_TEST=ai-harness:v013-5d3521ba PLANTUML_OFFLINE=1`. The [runner](./run.sh) uses the [native](./settled.config.ts), [display](./written-files.config.ts) and [preset](./context-chat.config.ts) configs with one worker and zero retries.

The [first retained-image overlay](./probe.patch) on `6177fefc` [failed](./receipts/probe.log): three profiles had already verified the downloaded file but Chromium had not emitted the download as a page `request`, and the FR desktop had not opened the Sidebar to reach the language selector. The [corrected overlay](./receipts/corrected.exit) passed all four using the native `download` event and explicit desktop Sidebar opening. It is separate from the frozen build and runtime evidence.

Frozen image `sha256:29bcae09e5cd8f59820f336b8146352ce01f3fcdeb1722a47456bc947fb05c28`: [build](./receipts/5d3521ba-build.exit), [typecheck](./receipts/5d3521ba-typecheck.exit), [four intercepted Context controls](./receipts/5d3521ba-display.exit), [nine responsive neighbors](./receipts/5d3521ba-neighbors.exit), [28 source/HTTP checks](./receipts/5d3521ba-owners.exit) and [14 no-update visuals](./receipts/5d3521ba-visual.exit) passed. The first [native](./receipts/5d3521ba-native.exit) and [preset](./receipts/5d3521ba-details.exit) processes both exited 139 with no output. Sequential same-image replays passed [six native cases](./receipts/5d3521ba-native-replay.log) (four downloads and two neighbors) and [one preset case](./receipts/5d3521ba-details-replay.log). The captures are from the native replay. A [host read](./receipts/host-early-read.log) attempted to read the replay files before they were written. All [140 Web paths and SHA-256 digests](./receipts/web-manifest-comparison.txt) equal `6177fefc`. [Checksums](./SHA256SUMS).

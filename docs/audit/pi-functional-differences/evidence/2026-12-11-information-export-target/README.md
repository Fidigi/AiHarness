# Full touch target for the Information history download

**Scope:** VIS-02, VIS-09, VIS-10 and QA-01 remain PARTIAL. Frozen candidate `4cbe458a96093b8dbed756c1f5dc46995d018ade`. The [existing native download](../2026-12-11-information-native-download/README.md) verified keyboard traversal, exact session JSON and Escape, not the size or touch activation of the link.

The [test overlay](./baseline.patch) on `c9f098a1` found a **17 CSS px** target in both phone profiles ([receipt](./receipts/red.log)); both fine-pointer desktop cases passed. `packages/web/src/components/session-info-panel.css` gives the existing direct export link a minimum 44 × 44 px hit area on coarse pointers only. The copy buttons, exact `href`, download format, Server authorization and dismissal behavior have not changed.

The [native journey](../../../../../e2e/conversation-live.spec.ts) retains Tab from Close, focus bounds and exact download assertions. Both phone profiles additionally check that the full localized link text fits and a point 2 px from the bottom hits that link. EN/dark 390 activates that point using Chromium touch; FR/light 320 and both desktop profiles still use Enter. Each observes one native download with the same exact session ID, cwd and ordered two-message payload, the original single model call and no additional API mutation. The exact unsent draft and route stay intact, and Escape still returns focus to the invoker. This is not a physical-device, screen reader, larger export, or system download UI qualification.

| Profile | Before | Frozen candidate |
| --- | --- | --- |
| FR/light 320 × 640 | [PNG](./captures/fr-320-light-before.png) | [PNG](./captures/fr-320-light.png) |
| EN/dark 390 × 844 | [PNG](./captures/en-390-dark-before.png) | [PNG](./captures/en-390-dark.png) |
| EN/light 1440 × 900 | Fine-pointer control | [PNG](./captures/en-1440-light.png) |
| FR/dark 1440 × 900 | Fine-pointer control | [PNG](./captures/fr-1440-dark.png) |

Pinned Pi Web `0.21.0` (`2ca2638e95d3381ae7f4a6404a63b09f031be2f3`) shows Full history on [desktop light](../2026-12-06/pi-web/captures/desktop-light-history.png) and [desktop dark](../2026-12-06/pi-web/captures/desktop-dark-history.png) and compact controls on [phone light](../2026-12-06/pi-web/captures/mobile-light-history.png) and [phone dark](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png). None shows the matching focused export within Information. No matching export parity is claimed.

## Replay

Freeze by `git archive` and `tar --touch`, copy pinned `build-inputs/plantuml.jar`, and run `make build-test IMAGE_TEST=ai-harness:v013-4cbe458a PLANTUML_OFFLINE=1`. The [runner](./run.sh) uses the [native](./settled.config.ts), [geometry](./written-files.config.ts) and [preset](./context-chat.config.ts) profiles with one worker and zero retries. The native fixture uses an emitted Server, synthetic account/model, loopback transport and disposable trusted workspace. The negative overlay only changes assertions in the browser test.

Frozen image `sha256:728460568392f72a97cc7069cd134651295ae8eaf10316eb633fc7af4ebc55fd`: [build within unchanged budget](./receipts/4cbe458a-build.log), [typecheck](./receipts/4cbe458a-typecheck.exit), [six emitted-Server browser cases](./receipts/4cbe458a-native.exit), [eight intercepted geometry and Context cases](./receipts/4cbe458a-display.exit), [nine responsive neighbors](./receipts/4cbe458a-neighbors.exit), [one preset case](./receipts/4cbe458a-details.exit), [28 source/HTTP checks](./receipts/4cbe458a-owners.exit) and [14 unchanged visual baselines](./receipts/4cbe458a-visual.exit) passed. The [emitted CSS excerpt](./receipts/css-scope.txt) shows the direct-link sizing in the Information stylesheet; the first [host evidence probe](./receipts/host-css-probe.log) required that new selector on the baseline and exited 1. No golden was updated. [Checksums](./SHA256SUMS).

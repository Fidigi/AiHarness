# Settled phone Return control still reduces reading height

**Status:** blocked at the unchanged 184,320 B eager gzip cap; VIS-04, VIS-05, VIS-09, VIS-10 and QA-01 remain PARTIAL. The retained revision `15009997` restores the `ceccefab` product and test bytes. No change to a golden, budget, queue, scroll or terminal policy.

The [long phone reply](../2026-12-11-long-phone-dock-reply/README.md) proved explicit navigation and exact Copy, not that showing Return preserves the reading band. With the original nonvirtualized settled reply and original PTY, a [test overlay](./baseline.patch) on `25ce2794` (image `sha256:c5351126ea0361a122a8d668c8f949d641aeec1eb09ab83148614abeaa0aeb88`) compares the actual log height after revealing Return by scrolling with the same settled log height at the tail. The [FR/light 320 × 640 baseline](./receipts/red.log) reaches the first paragraph but fails before the target-geometry checks: **67 CSS px** with Return vs **118 px** at tail. The unchanged EN/dark 390 × 844 neighboring journey passes. This is separate from the automatic-follow gap.

[FR/light baseline](./captures/fr-light-320-before.png) shows a full row for Return above the editor; [EN/dark control](./captures/en-dark-390-before.png) has more reading room. The pinned Pi Web `0.21.0` [light](../2026-12-06/pi-web/captures/mobile-light-history.png) and [dark](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) captures show compact composer's secondary row but no matching visible Return, long reply and real dock. No candidate captures exist.

`terminal-panel.css` already shares the 44 px inline Return in the scoped live portrait queue state. The candidate separated inline presentation from queue-only height ownership within the existing ≤360 px standalone dock. Frozen archive attempts with pinned offline PlantUML:

| Candidate | Result |
| --- | --- |
| `e9ae2833` | [184,331 B gzip](./receipts/e9ae2833-build.log) after lifting the existing two Return rules out of the queue guard |
| `f6391c6e` | [184,326 B gzip](./receipts/f6391c6e-build.log) with the unique `.queue-mode` guard for height only |
| `4c097adf` | [First build](./receipts/4c097adf-build-first.log) stopped at CLI TypeScript `SIGSEGV`; [same-archive replay](./receipts/4c097adf-build.log) failed at 184,328 B gzip after separating the equivalent tall-Chat media scope from the Files scope |

No new runtime/typecheck pass is claimed. The [host copy error](./receipts/host-copy.log) is separate. To reproduce the red, apply the overlay to a disposable checkout, copy the spec and [config](./settled.config.ts) into the retained image, and select `native long reply above dock`, one worker, zero retries. The [scoped runner](./run.sh) waits for the unchanged build gate before starting browser/owner verification. [Checksums](./SHA256SUMS).

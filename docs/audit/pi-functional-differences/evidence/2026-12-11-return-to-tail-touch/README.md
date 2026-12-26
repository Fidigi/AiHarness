# Full touch target for returning to the live tail — 2026-12-11

**Frozen candidate:** `c1069c83085b25a2fe115474a6e0244a61201ad2`, repository test image `sha256:f72a6897604d244bdf41f1eef1cfc71d1a824858ada7af52458f14bcedd11cc0`. VIS-04, VIS-09 and QA-01 remain PARTIAL. The native text button **Back to bottom** joins the shared coarse-pointer 44 × 44 CSS px rule. It stays above the editor in normal portrait; the separate, already-sized inline button remains the short-landscape presentation. No changes to the scroll-to-tail callback, unread counts, history read authority or draft lifetime.

## Candidate-bound verification

- The [baseline](./receipts/red.exit) uses `58672335` with the strengthened history fixture. Both phones report 40 px high; both desktops pass. In the [candidate](./receipts/c1069c83-display.exit), loading Earlier still reads one exact window. A tap 2 px inside the new lower edge of Back to bottom (or desktop Enter) removes the control and reaches entry 82 without another page request, changing the address or sending the draft. The short-landscape attached-draft and Stop neighbor passes in the same lane.
- Frozen build/typecheck and [eight source checks](./receipts/c1069c83-owners.exit) pass. A separate [intercepted live-scroll check](./receipts/c1069c83-live-scroll.exit) retains the unseen count and tail return during an active response. The [six paginated history captures](./receipts/c1069c83-visual.exit) and [16 metadata/command neighbors](./receipts/c1069c83-neighbors.exit) pass without updating goldens. [Three native loopback neighbors](./receipts/c1069c83-native.exit) check cold anchors, source preservation and late `before`/`around` retirement. The phone journey uses Chromium touch emulation.

## Visual review

| Profile | Before → after | Observed composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-320-light.png) → [after](./after/fr-320-light.png) | The extra 4 px is above the editor. The localized label remains on one line; the selected checkout and draft are unchanged. |
| EN/dark 390 × 844 | [before](./before/en-390-dark.png) → [after](./after/en-390-dark.png) | The larger target stays separate from Send, with a small reduction in visible passage height. |
| EN/light 1440 × 900 | [before](./before/en-1440-light.png) → [after](./after/en-1440-light.png) | Exact decoded match. |
| FR/dark 1440 × 900 | [before](./before/fr-1440-dark.png) → [after](./after/fr-1440-dark.png) | Exact decoded match. |

See the [decoded comparison](./receipts/decoded-comparison.txt). Pinned Pi Web `0.21.0` has a quieter inline editor and less footer chrome in its [mobile-dark history](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) and [desktop-light history](../2026-12-06/pi-web/captures/desktop-light-history.png); these are unmatched idle references, not an earlier-window return state. AiHarness retains one explicit text action in this layout. A larger permanent footer, mobile AT, physical touch and whole-product qualification are outside this slice.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-c1069c83 PLANTUML_OFFLINE=1` and `make typecheck`. Copy [the browser config](./notice-touch.config.ts) and [native config](./settled.config.ts) to `e2e/` inside disposable containers. See [validation commands](./run.sh) and [checksums](./SHA256SUMS). The separate live-scroll filter is `e2e/chat.spec.ts -g 'préserve le scroll de lecture'` with the same browser config.

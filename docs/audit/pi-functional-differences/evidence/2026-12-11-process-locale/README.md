# Match process token grouping to the message footer — 2026-12-11

**Frozen candidate:** `32fd47487c8dce5e890479f6b06280efe1b7d3d9`, test image `sha256:30091ef90b3fe834093c629599464e7ab6028db33dba593d78dc1b6a6211a0e0`. VIS-04, VIS-09, VIS-10 and QA-01 remain PARTIAL. The native main transcript process header now uses the selected interface locale to group its existing `totalTokens` value. The display still requires an explicitly reported total; it does not infer a process total or change the journal, model identifier, cost precision, duration, disclosures or file controls.

## Verification

- Both French cases [fail on the baseline `1e1611ed`](./receipts/red.exit) because the header retains `1,250` while the message footer uses `1 250`. All eight [metadata checks](./receipts/32fd4748-display.exit) pass on the candidate: each asserts that the process header and footer show the same localized count and retain their distinct existing six- and four-decimal USD displays. Exact text selection, exact saved file read, attached draft, URL and no dispatch remain checked. No goldens changed.
- Frozen [build](./receipts/32fd4748-build.exit) and [typecheck](./receipts/32fd4748-typecheck.exit), [15 source tests](./receipts/32fd4748-owners.exit), [eight responsive neighbors](./receipts/32fd4748-neighbors.exit) and [eight no-update agent-controls neighbors](./receipts/32fd4748-visual.exit) ran separately. The [five emitted-Server reading and selection cases](./receipts/32fd4748-native.exit) use a disposable loopback provider and qualify neighboring native behavior, not the combined French usage fixture.

## Visual review

| Profile | Before → after | Composition |
| --- | --- | --- |
| FR/light 320 × 844 | [before](./before/fr-mobile-light.png) → [after](./after/fr-mobile-light.png) | Narrow space now matches the footer. The header still wraps the model/usage below the heading, with no change to the selected reply, control positions or draft. |
| EN/dark 390 × 844 | [before](./before/mobile-dark.png) → [after](./after/mobile-dark.png) | Identical pixels, including the two-line process header and one-line footer. |
| EN/light 1440 × 900 | [before](./before/desktop-light.png) → [after](./after/desktop-light.png) | Identical pixels; the process caption and metrics still share a single line above the disclosure. |
| FR/dark 1440 × 900 | [before](./before/fr-desktop-dark.png) → [after](./after/fr-desktop-dark.png) | The single line stays right-aligned. Only its text pixels shift slightly; the footer and reading column do not move. |

Before images are the [previous metadata lot's reviewed output](../2026-12-11-metadata-locale/README.md), from `7dc2b580`, with all Web asset bytes proven equal to `1e1611ed` by the [inventory lot](../2026-12-11-locale-inventory/README.md). The [decoded comparison](./receipts/decoded-comparison.txt) bounds both French changes to the process header. The pinned Pi Web `0.21.0` references [desktop light](../2026-12-06/pi-web/captures/desktop-light-history.png) and [phone dark](../2026-12-06/pi-web/captures-remaining-profile/mobile-dark-history.png) are unmatched healthy histories: Pi places smaller arrow counts below the reply and does not have the same prominent process/metadata grouping there. This lot aligns formatting within AiHarness's denser grouping rather than changing the hierarchy. Singular/process step wording, selection overlap with the disclosure, other numeric fields and native physical-device/AT behavior are not qualified here.

Replay the exact archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-32fd4748 PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [display config](./notice-touch.config.ts), [native config](./settled.config.ts), [capture-only export](./capture.sh) and [checksums](./SHA256SUMS). The capture-only overlay ran all eight metadata profiles independently of the no-update gate.

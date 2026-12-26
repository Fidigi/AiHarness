# Read a delivered follow-up during the next live reply — not retained

VIS-03 remains **PARTIAL**. The earlier [phone Clear/delivery report](../2026-12-11-full-phone-dock-follow-ups/README.md) distinguished queue geometry from a delayed durable user bubble. The [test-only overlay](./baseline.patch) on frozen `7de83b17` reproduces the latter in all four existing emitted Server/Web scenarios ([log](./receipts/baseline.log)). The exact new prompt is present in loopback provider wire and Server history, while its queue row has retired and the next reply is held open. The browser has not yet rendered the user entry. Normal FR and EN and reduced FR first fail at the first delivery; FR reconnect shows the first follow-up after recovery and fails at the second, uninterrupted delivery.

| Baseline profile | Pending state, before the failing assertion |
| --- | --- |
| FR/light 390×844 | [Normal](./before/fr-light-390.png), [reduced viewport](./before/fr-light-390-reduced.png), [before reconnect](./before/fr-light-390-reconnect.png), [one pending after reconnect](./before/fr-light-390-reconnected-one-pending.png) |
| EN/dark 1280×900 | [Normal](./before/en-dark-1280.png) |

These reviewed PNGs show the test context, not the omitted DOM assertions. The [earlier successful terminal settlement](../2026-12-11-dock-queue-delivery/README.md) is not evidence that the bubble arrives while streaming.

## Candidate limits

The proposed Core signal was an empty `queue.delivered` event tied to the exact active run, published only after ordinary inter-turn follow-up entries are persisted. Queue kind, order and provider dispatch stay owned by `AgentRuntime`. The [Core source overlay](./receipts/core-overlay.log) passes six recovery and delivery tests on the retained Docker image, checking journal visibility before the next provider call and one signal per actual follow-up batch. It is not emitted Server or browser evidence for the proposal.

| Docker build | Approach | Eager gzip |
| --- | --- | ---: |
| [`9051042a`](./receipts/9051042a-build.log) | Guarded, separately awaited transcript-only read | 184,363 B |
| [`9d64cdee`](./receipts/9d64cdee-build.log) | Guarded transcript-only read using the shared canonical helper | 184,360 B |
| [`c0f3dcb7`](./receipts/c0f3dcb7-build.log) | Existing guarded canonical refresh, one added trigger | 184,327 B |
| [`a4586508`](./receipts/a4586508-build.log) | Existing refresh and single response data read | 184,327 B |

The unchanged 184,320 B cap rejects all four; none emits an eligible candidate or reaches the strengthened browser cases or typecheck. `c56ef0b5` restores the exact owner/test bytes of `976508de`. No new event, product behavior, snapshot change or criterion promotion is retained. The next viable design still has to meet the cap and verify stale-response retirement, exact mid-run user/assistant order, and the original draft and targeted Stop.

For baseline replay apply the patch only to the browser spec on the `7de83b17` test image; use the [settled config](./settled.config.ts) and `-g 'native dock queue delivery' --workers=1 --retries=0`. Build attempts used repository `make build-test` with the pinned offline PlantUML input. [Checksums](./SHA256SUMS) bind captures and receipts.

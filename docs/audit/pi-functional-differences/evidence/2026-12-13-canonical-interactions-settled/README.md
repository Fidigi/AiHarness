# Canonical interactions owner on the archive-search candidate

**Bounded QA-01 / EXT-01 / VIS-10 witness.** Frozen `328e53392dea650a98686b20e49573964f359ce1`, image `sha256:2bbc51bd4645e1e0b8da7c9502495cd6bbd5bf593abc519db3f30c03d80fa086`. Complete canonical `interactions` owner: **70/70**, one Chromium worker, zero retries, zero skipped/flaky/unexpected or missing cases and no updated references. [Build/browser phases](./receipts/e2e-suites.json), [container](./receipts/e2e-container.json), [accounting](./receipts/e2e-accounting.json), [export](./receipts/e2e-export.json) and [Make exit](./receipts/interactions.exit) agree on success. Complete native JSON/HTML; [verification](./receipts/verification.txt) joins invocation `7730565e-38ac-4ee6-935e-f181e6b791be` to the exact candidate image.

The queue, admission, single-asset-load and interaction-asset-load cases exercise current versus stale admission, request ordering/retirement, real renderer split-point delay/refusal, Stop routing and focus ownership with the canonical fixtures. The queue's synthetic intercepted APIs do not establish native Server/package execution. The [earlier `f18b89a5` 70/70 and `535a6c1c` 68/70](../2026-12-12-interaction-owner/README.md) remain separate receipts. The owner specs, config, Make target, dispatcher and queue references are unchanged from `f18b89a5`.

Reviewed existing queue references accepted by the four fresh comparisons: EN/light and dark desktop 1000×844, and EN/light and dark emulated phone 390×844. Desktop focuses the text input; phone focuses the dialog and retains the distinct large Cancel/Submit targets and the “2 waiting” label. These are reviewed references, not new actual captures. Geometry, axe and focus assertions do not qualify physical keyboards or AT. The installed package's FR/EN real Server cases and the [pinned cross-product catalogue](../2026-12-13-fresh-plugin-catalogue-pairs/README.md) are separate, not included in 70/70. No inline Web card, consent-policy change or combined product qualification.

## Replay

Freeze by `git archive 328e5339` and `tar --touch`; stage the [same pinned offline PlantUML as title](../2026-12-13-canonical-title-settled/README.md#replay). In that archive run:

```sh
make test-e2e IMAGE_TEST=ai-harness:v013-interactions-328e5339 \
  CONTAINER_PREFIX=aih-interactions-328e5339 PLANTUML_OFFLINE=1 \
  E2E_ARGS='--suite=interactions' \
  E2E_DOCKER_ARGS='--network aih-v013-composer-2057 --init --shm-size=1g'
```

[Checksums](./SHA256SUMS) bind the compressed original console and native report trees and receipts. No product, fixture or test changes, no promotion, and no effect on the [candidate's separate progress blocker](../2026-12-13-canonical-progress-blocked/README.md).

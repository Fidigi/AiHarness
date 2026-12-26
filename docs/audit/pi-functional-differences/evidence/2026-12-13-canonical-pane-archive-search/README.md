# Canonical pane owner on the archive-search candidate

**Bounded QA-01 / VIS-05 / VIS-10 witness.** Frozen `328e53392dea650a98686b20e49573964f359ce1`, image `sha256:2bbc51bd4645e1e0b8da7c9502495cd6bbd5bf593abc519db3f30c03d80fa086`. The unfiltered `pane` owner passes **19/19**, one worker and zero retries. Build, browser, container, exporter and Make exit 0. Complete native JSON/HTML and case accounting, no missing, skipped, flaky or unexpected cases, zero updated baselines. [Verification](./receipts/verification.txt) joins invocation `e5674a41-5393-4ca2-9883-fb2ba35d30f2` to the exact candidate image.

Actual emitted Web assets with intercepted APIs exercise Settings intent restoration, explicit fixture consent and return focus, selection anchors after viewport scroll, pane lifetime, global palette priority and keyboard focus. The Settings restoration case runs and passes. No case emits a fresh screenshot; this is behavioral owner evidence, not a new theme/localization/physical-input, emitted Server/PTY or shared-tabs visual witness. The pane spec and config, dispatcher and Make target are unchanged from the separate [`ea906072` 19/19](../2026-12-13-canonical-pane-settled/README.md); the earlier [`254c9f8b` 18/19 worker failure](../2026-12-13-canonical-pane-blocked/README.md) remains intact.

## Replay

Freeze by `git archive 328e5339` and `tar --touch`; stage the [same pinned offline PlantUML as title](../2026-12-13-canonical-title-settled/README.md#replay). In that archive run:

```sh
make test-e2e IMAGE_TEST=ai-harness:v013-pane-328e5339 \
  CONTAINER_PREFIX=aih-pane-328e5339 PLANTUML_OFFLINE=1 \
  E2E_ARGS='--suite=pane' \
  E2E_DOCKER_ARGS='--network aih-v013-composer-2057 --init --shm-size=1g'
```

[Phases](./receipts/e2e-suites.json) · [accounting](./receipts/e2e-accounting.json) · [container](./receipts/e2e-container.json) · [export](./receipts/e2e-export.json) · [checksums](./SHA256SUMS). No product, spec, fixture, permission or reference change. No criterion promotion; the [same candidate's progress blocker](../2026-12-13-canonical-progress-blocked/README.md) and full combined acceptance remain open.

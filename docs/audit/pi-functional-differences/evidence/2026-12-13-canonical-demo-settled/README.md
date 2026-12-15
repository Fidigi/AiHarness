# Canonical static Demo owner on the virtual-history candidate

**Bounded QA-01 packaging and presentation witness.** Frozen `38b31dee362b8b4f1d5666086631ae64f47e9172`, image `sha256:1a11f98be03fdad925dab716d3c81b4716712e2e5a36f0a7921b094957c8b4f5`. Unfiltered `demo` **8/8**, one Chromium worker, zero retries, missing, skipped, flaky or unexpected cases. Product preparation, Demo policy (9/9), fonts (2/2), types, artifact build, browser, container, exporter and Make exit 0. [Verification](./receipts/verification.txt) joins native invocation `7079bd1b-56fa-4b48-a75f-7b5e5d764ad3`, report accounting and exact image. Required JSON/HTML exported; no snapshot delta. No change to Demo, fixture, spec, route, authority or reference.

The command validates the nested static `/AiHarness/` deployment **shape**, not a deployment. The final artifact contains 71 files at the checked 90 KiB entry / 93 KiB eager gzip and 3,347 KiB offline figures as reported by the artifact checker. Earlier root and `/preview/AiHarness/` checks in the policy phase are separate from the eight cases. The owner asserts offline reload, synthetic replay and its exact original session, local reset/focus, deterministic previews and refusal to start a real terminal. The test registry and fixtures have no real provider, Server, PTY or account. The separate [native rich-renderer integration disposition](../2026-12-09/README.md#integration-and-failure-disposition) remains unchanged.

Reviewed EN/light desktop [Chat](./captures/demo-chat-desktop-light.png) and EN/dark desktop [Files](./captures/demo-files-desktop-dark.png): visible synthetic/no-backend statement, explicit fixture replay, and read-only source. On EN/light phone-width [Terminal](./captures/demo-terminal-mobile-light.png) the second tab row fits and the panel states no shell starts; the EN/dark [Reset](./captures/demo-reset-mobile-dark.png) frame preserves distinct Cancel and explicit local-state deletion. Chromium ran the complete 28-image matrix (six views plus reset in four profiles) without reference updates. These four retained images are actual captures, not baselines. This distinct Demo is English; no French, physical-input, screen-reader, Pi Web or native deployment evidence.

## Replay

Freeze by `git archive 38b31dee`, `tar --touch`, and stage the [same offline PlantUML as the virtual-history run](../2026-12-13-virtual-anchor-wheel/README.md#replay). In the archive:

```sh
make test-e2e IMAGE_TEST=ai-harness:v013-demo-38b31dee \
  CONTAINER_PREFIX=aih-demo-38b31dee PLANTUML_OFFLINE=1 \
  E2E_ARGS='--suite=demo' \
  E2E_DOCKER_ARGS='--network aih-v013-composer-2057 --init --shm-size=1g'
```

[Phases](./receipts/e2e-suites.json) · [accounting](./receipts/e2e-accounting.json) · [container](./receipts/e2e-container.json) · [export](./receipts/e2e-export.json) · [checksums](./SHA256SUMS). No criterion promotion or whole-product qualification.

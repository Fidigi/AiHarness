# Canonical linked-directory owner on the archive-search candidate

**Bounded QA-01 / VIS-10 evidence.** The full `linked` owner passes **45/45** on frozen `328e53392dea650a98686b20e49573964f359ce1`, image `sha256:2bbc51bd4645e1e0b8da7c9502495cd6bbd5bf593abc519db3f30c03d80fa086`. The [previous `458582e2` 45/45 witness](../2026-12-12-linked-owner/README.md) remains candidate-specific; the spec, config, dispatcher and Make target are unchanged from it. The [same candidate's progress failure](../2026-12-13-canonical-progress-blocked/README.md) is not repaired by this result.

Playwright uses one worker, zero retries and no snapshot updates. Phase, browser runner, container, exporter and Make exit 0. Required JSON and HTML export completely; all 45 named cases are reported, with no global error, skipped, flaky or unexpected case. [Verification](./receipts/verification.txt) joins the native phase and accounting invocation `4c2fd958-24cb-4168-b426-9530c42accab`, image and exit.

The owner serves built Web assets with intercepted APIs, not real filesystem linked-directory authority. It checks delayed/failed real JS/CSS, explicit loading/refusal and read admission, latest-only Sidebar/pane handoff, retirement on route change, and Escape/IME/focus against the eligible invoker. Consent and linked-folder intent stay separate from opening the presentation. Reviewed four EN/light 1280×720 report frames: [returned Sidebar after delay](./captures/sidebar-delayed.png), [panel invoker after rejection/recovery](./captures/panel-refused.png), [preserved IME-case draft](./captures/sidebar-ime.png), and [panel invoker after the consent-focus case](./captures/panel-consent.png). These are end-of-case frames, not captures of intermediate pending/refused/consent states. The owner has no FR, dark, physical-device, actual IME, AT or emitted-Server linked-directory claim.

## Replay

Use `git archive 328e5339` and `tar --touch`; stage the [same pinned offline PlantUML as title](../2026-12-13-canonical-title-settled/README.md#replay). In that archive run:

```sh
make test-e2e IMAGE_TEST=ai-harness:v013-linked-328e5339 \
  CONTAINER_PREFIX=aih-linked-328e5339 PLANTUML_OFFLINE=1 \
  E2E_ARGS='--suite=linked' \
  E2E_DOCKER_ARGS='--network aih-v013-composer-2057 --init --shm-size=1g'
```

[Phases](./receipts/e2e-suites.json) · [container](./receipts/e2e-container.json) · [accounting](./receipts/e2e-accounting.json) · [export](./receipts/e2e-export.json) · [checksums](./SHA256SUMS). Original console, JSON and HTML tree are compressed in `receipts/`; the four PNGs come from the matching JSON attachments. No product, spec, fixture, policy or baseline change. No criterion promotion or aggregate claim.

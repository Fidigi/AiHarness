# Canonical title owner on the settled archive-search candidate

**Bounded QA-01 evidence.** The full `title` owner passes **3/3** on `328e53392dea650a98686b20e49573964f359ce1`, the same frozen image as the [canonical workspace and locale owners](../2026-12-13-canonical-workspace-locale-settled/README.md). No spec, title fixture, production code, retry or baseline change. Build preparation, browser, container, exporter and Make exit 0. Required JSON and HTML export completely; no skipped, missing or flaky cases and zero snapshot deltas. The [previous 0/2 on `3e44ebca` and 3/3 on `7f8d2fab`](../2026-12-12-locale-title-owners/README.md) remain separate receipts.

A real metadata producer retitles the exact session and publishes a compaction notice without replacing its SSE subscription, changing the route, moving the caret or losing its unsent draft. Neither retitle sends a model run. The separate navigation case verifies retirement of the previous subscription. This uses emitted Web and Server, a synthetic workspace and a local test command; no intercepted event stream or live account.

Reviewed the [EN/dark desktop 1440×900](./captures/en-metadata-draft.png) and [FR/light phone width 390×844](./captures/fr-metadata-draft.png) frames: the full new title, literal producer notice and focused Unicode draft are visible. The desktop Sidebar truncates the row title; the conversation heading does not. One persistent SSE subscription and the caret position are assertions, not claims inferred from images. This is not an OS keyboard, screen-reader or equivalent Pi Web review.

## Replay

Freeze by `git archive 328e5339` and `tar --touch`; stage offline `build-inputs/plantuml.jar` SHA-256 `71972b58fe9208a78bbed614c806042b8404ca5f24022581d986bd9a1cc9463e`. In that archive run:

```sh
make test-e2e IMAGE_TEST=ai-harness:v013-title-328e5339 \
  CONTAINER_PREFIX=aih-title-328e5339 PLANTUML_OFFLINE=1 \
  E2E_ARGS='--suite=title' \
  E2E_DOCKER_ARGS='--network aih-v013-composer-2057 --init --shm-size=1g'
```

[Phases](./receipts/e2e-suites.json) · [container](./receipts/e2e-container.json) · [accounting](./receipts/e2e-accounting.json) · [export](./receipts/e2e-export.json) · [verification](./receipts/verification.txt). Compressed original console and native reports are in `receipts/`; [checksums](./SHA256SUMS) bind this lot. QA-01 remains PARTIAL. No combined journey, historical-failure reclassification or whole-product qualification.

# Canonical workspace asset owner on the frozen candidate

`dd519dd1ce2b67c2ede4f3a8e967ee42cc792082`, Docker `sha256:f3a7fc7134b45b2d245a8840b88b757da0ce9f9d0d6e0d3e7186162f6a4648e1`. No code changes. This is the complete `workspace` browser owner, not the combined parallel-worktree acceptance journey.

From `git archive dd519dd1` (extracted via `tar --touch`) with the pinned `build-inputs/plantuml.jar`, run:

```bash
make test-e2e IMAGE_TEST=ai-harness:v013-dd519dd1-workspace-audit \
  CONTAINER_PREFIX=aih-workspace-dd519dd1 PLANTUML_OFFLINE=1 \
  E2E_ARGS='--suite=workspace' \
  E2E_DOCKER_ARGS='--network aih-v013-composer-2057 --init --shm-size=1g'
```

[Make log](./receipts/make.log.gz), [accounting](./receipts/e2e-accounting.json), [native report](./receipts/playwright.json) and [export](./receipts/e2e-export.json): **17 expected, zero unexpected/flaky/skipped/missing**, one Chromium worker, zero retries, runner/browser/final exit 0. Required reports copied; no baseline updated. The owner uses real production assets from its preview host and deliberate API/asset interception. It verifies lazy Files/palette admission, delay/refusal, intent retirement, cached reopen and focus preservation. It does not certify real read/trust/transcript ownership; [emitted Server and installed questionnaire](../2026-12-12-rejected-questionnaire-reload/README.md) and [emitted CLI/PTYS](../2026-12-12-cli-selector-qualification/README.md) have separate receipts on this image.

Reviewed the canonical [EN/light](./captures/palette-refused-en.png) and [FR/light](./captures/palette-refused-fr.png) desktop refusal attachments: localized notice, focused unchanged draft, visible Send. No new narrow/dark image was captured by these two cases. The older `817d847f` [aggregate log](../2026-12-10-recovery/commands/817d847f-full-test-e2e.log.gz) remains failed: its workspace owner had 15 passes and two failures when failed modulepreload and import fetched the same palette asset twice but the oracle required one request. The later [focused correction](../2026-12-11-palette-refusal/README.md) at `3a84da51` expects one refused asset identity, no requests on reopen and exactly one new request on successful document reload. Its oracle remains unchanged in this run; that corrected behavior now passes in the canonical whole owner with complete export. This does not reconcile the earlier aggregate/other-owner failures, provide fresh Pi Web pairs or settle the §10 matrix. QA-01 remains PARTIAL.

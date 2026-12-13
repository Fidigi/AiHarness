# Canonical progress owner blocked on the archive-search candidate

**Bounded QA-01 failure receipt; not a qualification.** Frozen archive `328e53392dea650a98686b20e49573964f359ce1`, offline PlantUML as in the [same candidate's title run](../2026-12-13-canonical-title-settled/README.md), same Docker image. Invoked unfiltered `make test-e2e IMAGE_TEST=ai-harness:v013-progress-328e5339 CONTAINER_PREFIX=aih-progress-328e5339 PLANTUML_OFFLINE=1 E2E_ARGS='--suite=progress' E2E_DOCKER_ARGS='--network aih-v013-composer-2057 --init --shm-size=1g'` in the archive. One Chromium worker, zero retries, disposable workspace and local provider. No product, test, fixture, cap, mask, timeout or baseline edits.

| Boundary | Observed outcome |
| --- | --- |
| Build | [Native phase](./receipts/e2e-suites.json) code 0, no signal |
| Browser | **36/37**; `live queue all/one-at-a-time: recall, clear, draft/reconnect and exactly-once provider delivery` at `e2e/tool-progress.spec.ts:986:3`, duration **0 ms**, `worker process exited unexpectedly (code=null, signal=SIGSEGV)`. No retries, skips, flaky case or failed-case attachment. |
| Container | [Docker state](./receipts/docker-state.txt) exit 1, no OOM kill; browser dispatcher code 1 without a dispatcher signal |
| Host | [Original Make stream](./receipts/progress.log.gz) ends after 14 progress dots; no captured Make exit or normal export/accounting files in the frozen archive. The reason for the truncated host stream is unverified. |
| Recovered from original container | [Docker log](./receipts/progress-docker.log.gz), [Playwright JSON](./receipts/playwright.json.gz) and [HTML index](./receipts/playwright.html.gz) copied out separately. This does not claim successful Make export. |

[Verification](./receipts/verification.txt) counts 37 named cases and preserves the exact failed disposition. Successful checkpoints use unchanged EN/FR light/dark desktop/mobile references; reviewed representative English completed and French failed-state references in the [earlier 37/37 progress witness](../2026-12-12-canonical-progress/README.md). Those images are references, not fresh captures or evidence of the crashed case. The older `a80ae08d` pass and its separate preparation/browser failures remain intact. No unchanged retry or diagnosis of the signal; this owner is unqualified on `328e5339`. No effect on the 37-row tally. [Checksums](./SHA256SUMS).

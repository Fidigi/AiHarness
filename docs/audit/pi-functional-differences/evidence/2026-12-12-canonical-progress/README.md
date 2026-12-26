# Complete canonical tool-progress owner on the current candidate

**Bounded QA-01 evidence.** The complete repository `progress` owner passes **37/37** on `a80ae08d66907a1302a8a32ba97075c819b5d4c5`, image `sha256:212760d958789ebb24d19ec114fac74f990d31ac2a3e30836494b0d28b48bbf0`. This is the same image as the independently verified [narrow Family candidate](../2026-12-12-narrow-family-child/README.md), not a screenshot overlay. No product, test, reference or existing tolerance changed in this lot. The progress spec, owning config and screenshot tree are unchanged from `b58ee0c6`.

## Reproduction and accounting

Extract `git archive a80ae08d` using `tar --touch`; stage the pinned `build-inputs/plantuml.jar` (`71972b58fe9208a78bbed614c806042b8404ca5f24022581d986bd9a1cc9463e`). Run once without filters, overrides, retries or baseline updates:

```sh
make test-e2e IMAGE_TEST=ai-harness:v013-a80ae08d-progress \
  CONTAINER_PREFIX=aih-a80ae08d-progress PLANTUML_OFFLINE=1 \
  E2E_ARGS='--suite=progress' \
  E2E_DOCKER_ARGS='--network aih-v013-composer-2057 --init --shm-size=1g'
```

[Build and browser phases](./receipts/e2e-suites.json) each exit 0 without a signal. [Playwright](./receipts/playwright.json.gz) and [repository accounting](./receipts/e2e-accounting.json) agree: 37 expected, zero unexpected/flaky/skipped, no unaccounted owner. [Export](./receipts/e2e-export.json) has all required reports, an empty baseline-delta tree and final exit 0. [Make log](./receipts/make.log.gz) records 17.5 minutes for Playwright. Later cases emit `[Server] Request failed.` messages without test failures; those lines are retained. The disposable source Server, Vite preview of built Web assets, mock/local provider and genuine extension progress are browser evidence; no separate HTTP or CLI pass is inferred from this run.

## Visual scope and prior failures

The existing locator comparisons run for EN desktop/mobile light/dark preparation, running, durable completion, cancellation and clearing, and for FR desktop/mobile light/dark durable failure. Reviewed the EN light desktop and dark phone completed references and the FR dark desktop and light phone failure references: literal tool text, distinct terminal labels, visible details focus and non-authoritative JSON all remain separate. The magenta rectangle is the existing host-duration mask. These are reviewed references exercised by the current comparisons, not freshly exported pass captures or equivalent-state Pi Web pairs. The collector emitted no standalone PNG on this successful run. No physical-device or AT-speech claim.

- [`c39158c1`](../2026-12-12-progress-mobile-references/README.md) remains **35/37** with two EN mobile snapshot failures; the eight reference changes and scoped overlay had separate receipts.
- `b58ee0c6` still has a separate canonical browser subprocess `SIGSEGV` after successful preparation, unknown case counts and incomplete export. [`458582e2`](../2026-12-12-progress-build-blocked/README.md) still has a Web TypeScript `SIGSEGV` in preparation, with `progress` uninvoked. The current pass does not diagnose or erase those outcomes.

The full `progress` owner is now verified on this candidate. QA-01 remains PARTIAL: the settled owner matrix, equivalent-state Pi Web pairs, plugin-present/plugin-absent overlaps and other aggregate failures are not resolved by this single pass.

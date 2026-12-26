# Canonical progress owner passes on the Changes-name candidate

**Bounded QA-01 witness.** Frozen archive `6b5f773c706d255a1ae42d537212e1f996eb5073`, Docker image `sha256:a67d52e6ef060d2973bd0146e90f0854ff84a072d178e9303554c57b9e4785df`. The [unfiltered `make test-e2e` invocation](./run.sh) selected only `--suite=progress`, with the pinned offline PlantUML, internal bridge and disposable local tool/provider fixtures. This owner uses emitted Web with the repository Server started from source. No candidate product, runner, quota, timeout, retry, comparison or baseline override.

| Qualification boundary | Receipt |
| --- | --- |
| Native build and browser phases | [Both exit 0](./receipts/e2e-suites.json); one Chromium worker, zero retries, **37/37** distinct cases, no skips or flaky dispositions. The queue `all/one-at-a-time` case that did not start in the older attempt passes here. |
| Container, host, reports | [Container](./receipts/e2e-container.json), [Make](./receipts/progress.exit) and [export](./receipts/e2e-export.json) exit 0, no OOM or updated reference artifacts. [Accounting](./receipts/e2e-accounting.json.gz), [Playwright JSON](./receipts/playwright.json.gz) and [HTML index](./receipts/playwright.html.gz) come from that same invocation. |
| Joined check | [Verification](./receipts/verification.txt) uses the [shared verifier](../2026-12-13-canonical-workspace-locale-settled/verify.mjs) with owner `progress`, count `37` and the recorded image ID; invocation `b4fb561d-b9d7-46a1-bce8-0c72adabaa5e`. |

## Fresh reviewed card crops, separate from the canonical result

The [test-only capture overlay](./receipts/capture-overlay.diff) has **4/4** focused cases on the same image, one worker and zero retries. It captures unmasked cards after the same comparison, without regenerating references or changing the host-duration oracle. The shots retain the literal tool output, the translated status and the warning that claimed cost and permissions are not authoritative. Phone text wraps instead of truncating the status or actions in these crops.

- EN completed: [desktop light](./captures/en-desktop-light-completed.png) and [phone dark](./captures/en-mobile-dark-completed.png).
- FR failed: [desktop dark](./captures/fr-desktop-dark-failed.png) and [phone light](./captures/fr-mobile-light-failed.png).

Replay the capture overlay independently: apply with `git apply --unidiff-zero` to the frozen sources, copy its `e2e/tool-progress.spec.ts` into the disposable image container, then `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test --config=e2e/tool-progress.config.ts --workers=1 --retries=0 --reporter=list,json --grep 'desktop-light: genuine live phase|mobile-dark: genuine live phase|desktop-dark: French leaf copy|mobile-light: French leaf copy'`. These crops are not Pi Web pairs or physical-device/AT evidence.

The [original `328e5339` 36/37 worker SIGSEGV and incomplete host export](../2026-12-13-canonical-progress-blocked/README.md) remain separate and undiagnosed. The later [test-only archived attention change](../2026-12-13-archived-attention/README.md) has its own focused receipts, not this full invocation. This qualifies the named owner only on `6b5f773c`, not the complete §10 matrix, standard suite or whole-product scope. No criterion promotion. [Checksums](./SHA256SUMS).

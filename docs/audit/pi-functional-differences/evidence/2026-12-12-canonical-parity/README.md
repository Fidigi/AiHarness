# Canonical public CLI, installed SDK and process parity on the frozen candidate

`dd519dd1ce2b67c2ede4f3a8e967ee42cc792082`; Docker `sha256:f3a7fc7134b45b2d245a8840b88b757da0ce9f9d0d6e0d3e7186162f6a4648e1`. No code changes. Same image as [the emitted CLI PTY owner](../2026-12-12-cli-selector-qualification/README.md), [the canonical workspace browser owner](../2026-12-12-workspace-owner/README.md) and [the emitted HTTP/browser questionnaire boundary](../2026-12-12-rejected-questionnaire-reload/README.md), but different processes, workspaces and acceptance assertions.

From `git archive dd519dd1` (extracted via `tar --touch`) with the pinned `build-inputs/plantuml.jar`, run:

```bash
make test-parity IMAGE_TEST=ai-harness:v013-dd519dd1-cli-audit \
  CONTAINER_PREFIX=aih-cli-parity-dd519dd1 RUN_ID=parity-dd519dd1 PLANTUML_OFFLINE=1
```

[Make log](./receipts/make.log.gz), [container](./receipts/container.json), [export](./receipts/export.json) and [accounting](./receipts/accounting.json): **510 paired terminal passes** across four files, no missing case or unhandled error, runner/final/Make exit 0. Existing synthetic inputs and complete public suite, no filter. Keep evidence families separate:

| File | Paired terminal passes | Boundary |
|---|---:|---|
| `functional-parity.test.ts` | 30 | Existing CLI/JSON/RPC/session/extension golden scenarios and harness controls. |
| `installed-executable.test.ts` | 460 | Local packed-package consumers, executable/public SDK/process fixtures. Includes the [typed questionnaire author](../2026-12-12-installed-sdk-questionnaire/README.md), the added case since historical `817d847f`. Local installation is not registry publication or Web rendering. |
| `installed-process.test.ts` | 17 | Owned direct child/descriptor/lifetime test process controls, distinct from real interactive PTY behavior. |
| `provider-coverage.test.mjs` | 3 | Typed model declarations and passive native host projections, not live service acceptance. |

The [historical parity pass](../2026-12-10-recovery/commands/817d847f-full-test-parity.log.gz) had 509 passes; it remains a separate candidate receipt. No new visual state arises from this command. No aggregate root or browser gate was replaced, earlier failures are not waived, and the isolated public suite cannot satisfy Pi/Pi Web behavioral equivalence or the combined §10 owner matrix. QA-01 remains PARTIAL.

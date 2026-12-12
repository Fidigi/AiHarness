# Emitted CLI selector owner: current isolated result

Frozen `dd519dd1ce2b67c2ede4f3a8e967ee42cc792082`; Docker `sha256:f3a7fc7134b45b2d245a8840b88b757da0ce9f9d0d6e0d3e7186162f6a4648e1`. No code changes. This supplies a separate CLI process receipt for QA-01, not a joined CLI/HTTP/browser scenario.

From `git archive dd519dd1` (extracted via `tar --touch`) with the pinned `build-inputs/plantuml.jar`, run:

```bash
make test IMAGE_TEST=ai-harness:v013-dd519dd1-cli-audit \
  CONTAINER_PREFIX=aih-cli-selector-dd519dd1 RUN_ID=selector-dd519dd1 PLANTUML_OFFLINE=1 \
  TEST_ARGS=packages/cli/src/cli/resource-selector-boundaries-process.test.ts
```

[Make log](./receipts/make.log.gz), [container](./receipts/container.json), [export](./receipts/export.json) and [accounting](./receipts/accounting.json): **44 paired terminal passes**, one observed file, no missing case or unhandled error. Make/runner/final exit 0. The emitted CLI uses temporary roots and the mock model. This owner executes 36 print/JSON/RPC cases and eight actual regular/fullscreen PTYs: literal additions, excluded or refused paths before body reads, terminal resource inventory and successful `/quit`. There is no browser screenshot or locale/theme claim from these terminal tests. The same image's separately owned [HTTP and localized browser receipt](../2026-12-12-rejected-questionnaire-reload/README.md) remains distinct.

The [historical root log](../2026-12-10-family-actions/commands/817d847f-full-test.log.gz) on `817d847f` is still failed: `fullscreen/prompt: reports the admitted literal resource` observed an empty terminal projection instead of `resource-boundary: ` at the first 10-second readiness check (12,358 root passes and one failure). The [owner source blob](./receipts/owner-blobs.txt) is identical at both commits. This run did not reproduce that failure in isolation; it does not explain the readiness failure or establish a full-root pass. No timeout, trust check, or test oracle changed. QA-01 remains PARTIAL; parity, canonical browser owner results and the combined §10 matrix are separate receipts.

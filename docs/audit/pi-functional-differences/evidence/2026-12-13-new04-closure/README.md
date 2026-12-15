# Close NEW-04: owned external usage receipts

**Verified candidate:** `91748beed3f2c5a06786581fb31f815012465cf0` ([image ID](./receipts/image.txt), [pinned PlantUML check](./receipts/plantuml.txt), [frozen build and typecheck](./receipts/91748bee-typecheck.log.gz)). The native extension author API is `context.hostControl.recordExternalUsage({id, usage})` in explicitly invoked idle commands, or `createExtensionHostUsage` for a caller-owned Core SDK host. It is not a Pi API alias or an ordinary model/tool accounting path.

## Acceptance on the same candidate

| Clause | Evidence |
|---|---|
| Scoped and validated native receipt | [104 Core/HTTP owner cases](./receipts/final-owners.log.gz) include exact session/canonical trust, idle-command-only and tool-context exclusion, cancellation after return, invalid cost/conflicting ID refusal, a second authorization failure at write admission, and unchanged cache notices. The optional writer receives explicitly measured USD with optional normalized token counts. A known credential is not an allowed receipt ID. Generic custom append cannot impersonate the reserved receipt type. |
| Durable ancestry and copies | The receipt is a private, parented `custom` entry in the existing journal. The memory/durable Core cases replay an identical concurrent submission once, retain it in a clone and an exact-user fork, and exclude it from the active subtotal after selecting an earlier leaf while retaining it in history. A cold manager reload and retry retain one physical receipt. Session/message content and context are not replaced. |
| No synthetic message or double billing | The Core test adds one receipt to an independently measured assistant and an outer Code mode tool result: **$0.4375 / 14 tokens**, including **$0.25 / 7 tokens** external and no second charge for nested usage. The HTTP case combines the synthetic receipt with a prior measurement: **$0.375 / 10 tokens**, with one existing message and the existing diagnostic context field unchanged at three tokens. The command reaches neither a model stream nor the provider billing callback; a peer session remains unchanged. |
| Actual CLI and public SDK consumers | [6 emitted CLI cases](./receipts/final-cli.log.gz) cover memory/durable RPC statistics and real regular/fullscreen PTYs across reload/restart: the duplicate costs **$0.25**, not **$0.50**. The built public package's [two SDK cases](./receipts/final-sdk.log.gz) cover an external consumer, cold durable stats, the accepted type and rejection of missing price or scope overrides. The high-level SDK does not acquire a new implicit command host. |
| HTTP and Web agree | Two [emitted Server/Web journeys](./receipts/final-focus.json.gz) explicitly run the same synthetic local extension command in the same session twice across browser reload. The real Info endpoint and Chromium agree on **$0.250000 / 7 tokens**, zero messages and no model/context use. Captures: [EN dark 1440 × 900](./captures/en-information.png), [FR light 390 × 844](./captures/fr-information.png). The ordinary command-result notice temporarily overlays upper identity fields; it does not cover the amount, tokens or counts. No Info layout change in this lot. |

## Regression and earlier outcomes

- The [predecessor overlay](./receipts/predecessor.json.gz) on `1d63bb24` reaches both native command requests but returns HTTP 500 when the fixture uses the absent receipt capability; both cases fail before any reading claim.
- `7078f7f0` [build/typecheck](./receipts/7078f7f0-typecheck.log.gz) stopped on the manager prepare callback returning `boolean` instead of `false | void`. The final callback retains that admission contract.
- The first final-image [Information gallery invocation](./receipts/final-visual.log.gz) exited before running cases because the emitted WebServer subprocess segfaulted (`139`). The same-image [replay](./receipts/visual-replay.json.gz) passed **6/6** on unchanged references. The initial result is not erased.
- All [142 Web paths and SHA-256 digests](./receipts/web-manifest.txt) match `1d63bb24` ([comparison](./receipts/web-comparison.txt)); [eager gzip](./receipts/bundle-exact.txt) is **184,211 / 184,320 B**.

## Replay and limits

Use `git archive` and `tar --touch`; stage the pinned `build-inputs/plantuml.jar`, then `make typecheck IMAGE_TYPECHECK=ai-harness:v013-91748bee PLANTUML_OFFLINE=1`. For the browser, copy [usage-review.config.ts](./usage-review.config.ts) to `e2e/`. The scoped runs use `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test … --workers=1 --retries=0 --reporter=list,json`, one internal bridge per run, `CI=1` and `--init --shm-size=1g`. Source owners and emitted CLI/SDK consumers run with `--network none`, with independent reports. [Artifact checksums](./SHA256SUMS).

**NEW-04 is DONE** for native external usage in the existing session journal. The receipt is a declaration by a trusted extension, not vendor verification, new global billing, arbitrary background or side/child execution, cross-process compare-and-swap, or integrated QA-01 qualification.

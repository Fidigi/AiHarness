# Old-revision component cleanup remains exact-session owned

**Bounded EXT-01 / QA-01 source-HTTP witness.** Frozen test commit `93a8b015361ba68e822a91cbdabcccb471a63ca4`, image `sha256:caefccd869d45e7eebcfc8e474bac4204389615ec4ecc71c95221d9ee80ef25e`. No product, trust, public API, retry or cancellation-policy change. The [installed browser owner](../2026-12-13-component-stale-key/README.md) already verifies obsolete ordinary input refusal and current-revision UI Cancel. It does not exercise obsolete-revision cleanup across concurrent sessions. The existing [native adapter contract](../../../../ai/topics/extensions/terminal-components.md#headless-serverweb-adapter) distinguishes stale ordinary input from safe exact-ID cancellation.

The extended `packages/server/src/api/extension-execution-http.test.ts` uses the real authenticated local source Server with the existing disposable native extension and synthetic workspace. A's command component is already at count 1 / 100 columns. A separate command in B accepts a key, advancing B's frame revision while A remains pending. With B's **previous** revision and exact component ID:

| Request | Observed outcome |
| --- | --- |
| POST Cancel under **A's** session | **404 `TERMINAL_COMPONENT_NOT_FOUND`**. Both complete current component frames remain unchanged. |
| Same Cancel under **B's** session | **200** with no B component remaining. B's original command returns exactly `{"status":"cancelled"}`. Duplicate cleanup is **404**. |
| Read A, then complete with its own current revision and Enter | A retains its full frame and completes with its original value `1`. No model traffic or journal messages. |

This does not say stale **keys** are admitted, nor that cancellation bypasses trust. The input owner still checks exact session/ID and current authorization before cleanup. The neighboring authenticated, trust-withdrawal, reload and disconnect assertions remain in the same source case. No new browser UI, loader, effects, or extension authority.

## Verification

- [Pre-freeze overlay](./receipts/overlay.log.gz) on `79e8dd6e` passes **1/1** selected source HTTP case; 35 unrelated cases filtered. [Frozen complete source owners](./receipts/owner.log.gz) **60/60** (36 HTTP, 17 Core, 7 Web locale), one worker, network-none loopback.
- [Build](./receipts/build.exit) and [types](./receipts/typecheck.exit) exit 0 with pinned offline PlantUML. The **1,426** [emitted Web/Server/Core paths and hashes](./receipts/asset-comparison.txt) match `79e8dd6e`. Equality is package provenance, not execution of this new source case against the emitted Server.
- Replay the [runner](./run.sh) with `archive/` from `git archive 93a8b015` and `tar --touch`; stage the [pinned PlantUML](./receipts/plantuml.txt). No failed commands for this lot. No new visual surface: applicable EN/dark desktop and FR/light phone captures stay bound to the distinct earlier emitted browser owner, not to this source-HTTP Cancel request.

EXT-01 and QA-01 stay PARTIAL. No new CLI, Web panel, AT or whole-product qualification. [Checksums](./SHA256SUMS).

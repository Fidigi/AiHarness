# Withdrawal of an unanswered package tool questionnaire — EXT-01 (bounded)

Candidate `f478b41a020e74a077c9ca4db5a6cd81715b57a6` ([Docker image](./receipts/f478b41a-image.txt)) adds two test cases to the [existing native conversation suite](../../../../../e2e/conversation-live.spec.ts). No runtime, Web asset, trust or reload-policy changes. The [earlier installed tool scenario](../2026-12-12-installed-tool-questionnaire/README.md) removed the package after an answered request had completed; the [source HTTP owner](../../../../../packages/server/src/api/interaction-queue-http.test.ts) tests preservation on rejected reload and retirement on committed reload. This lot verifies the actual installed tool and active browser form during removal and committed reload, using a disposable project and loopback provider.

The provider issues one `packaged_review` call only after the installed tool is advertised. The selected decision and entered note are unsent. Removing the project package alone leaves the original request ID, visible form, exact note, focus and `tool` phase intact, with one upstream call. Explicit executable reload commits, closes the form and retires the request without a response POST from the browser. The tool returns only `Questionnaire cancelled` under the original tool-call ID, both in the Server journal and on the next provider request. Neither the unsubmitted form note nor the independent composer draft reaches the provider. A deliberately late HTTP answer returns `404 EXTENSION_INTERACTION_NOT_FOUND`. The same run completes after exactly two upstream calls, with the original conversation URL and composer draft intact. A fresh run does not receive the removed tool and completes after one call, without a form or tool result.

| Profile | Package removed, form still pending | Request retired after reload | Fresh turn without the package |
|---|---|---|---|
| FR / light / 320 × 640 | [Pending](./captures/fr-light-320-pending.png) | [Retired](./captures/fr-light-320-retired.png) | [Absent](./captures/en-light-320-absent.png) |
| EN / dark / 1440 × 900 | [Pending](./captures/en-dark-1440-pending.png) | [Retired](./captures/en-dark-1440-retired.png) | [Absent](./captures/en-dark-1440-absent.png) |

Capture review: the pending dialogs show the literal author strings, localized action labels and the exact focused note. The retired views show the preserved composer text and the continuing run with its Stop control. The fresh view resets locale to EN by fixture, including the 320 px case; it is not evidence for FR preference persistence.

## Verification

- A pre-freeze [overlay](./receipts/overlay.log) on `2630a5ad` passed both new cases; this is separate from the frozen build.
- Frozen archive with pinned offline PlantUML: [build](./receipts/f478b41a-build.log), [workspace and parity types](./receipts/f478b41a-typecheck.log), [ten native questionnaire cases](./receipts/f478b41a-focused.log), [44 Core/HTTP interaction owner cases](./receipts/f478b41a-owners.log), [four browser neighbors](./receipts/f478b41a-neighbors.log), and [six unchanged interaction visuals](./receipts/f478b41a-visual.log).
- The [budget gate](./receipts/f478b41a-budget.log) passed. The [whole dist comparison](./receipts/web-manifest-comparison.txt) retained 140 identical paths and hashes vs `2630a5ad`, including 184,318 / 184,320 B eager gzip. Core/HTTP ran on network-none; Chromium used the existing unexposed Docker bridge. [Runner](./run.sh) and [checksums](./SHA256SUMS) bind these artifacts.

This is not a rejected-generation browser proof, physical-device or screen-reader qualification, focus-restoration claim after the dialog disappears, broader workspace/trust retirement, or richer Web execution. EXT-01 remains PARTIAL.

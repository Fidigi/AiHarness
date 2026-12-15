# Verify installed component input retirement after workspace trust withdrawal

**Bounded EXT-01 evidence.** The source HTTP owner already verifies trust revalidation during component input. The [installed browser owner](../2026-12-12-component-session-retirement/README.md) already verifies exact session retirement and executable withdrawal by reload. This test-only lot qualifies the installed package's browser input and disposal after an explicit trust withdrawal on the emitted Server. It adds no product behavior or permissions.

## Exact boundary

The existing installed headless-component case starts its command in the exact conversation with an unsent Unicode draft. One `j` reaches the focused component and changes the frame to `HEADLESS_COMPONENT 1`. An authenticated `DELETE /api/workspaces/trust` with the exact disposable cwd and `confirm: true` returns `operationTrusted: false`. The browser then presses `j` again: the POST addresses the same session and frame, and the real Server rejects it with **403 `PROJECT_TRUST_REQUIRED`**. The command returns the exact cancelled result, its dialog disappears, and the parent address and draft survive. A late submission against that frame returns **404 `TERMINAL_COMPONENT_NOT_FOUND`**. No second key reaches the fixture, no component remains in the session snapshot, and the trace records exactly one additional disposal. Model dispatch, run state and journal remain empty. Only the test fixture's original trust is explicitly restored and resources reloaded for the existing package withdrawal control; restored trust is not used to revive the old frame.

| Profile | Before withdrawal | After refused input |
|---|---|---|
| EN dark 1440×900 | [Focused component](./captures/en-dark-1440-before.png) | [Draft restored](./captures/en-dark-1440-after.png) |
| FR light 390×844 | [Focused component](./captures/fr-light-390-before.png) | [Draft restored](./captures/fr-light-390-after.png) |

Both reviewed profiles show the author-supplied inert frame and input focus, then the original composer with the exact draft. The network-none fixture shows an offline banner even while loopback API requests work; the screenshot is not evidence that the workspace chrome reflects the external trust decision. The witness is retirement on refused input, not immediate passive retirement on trust mutation, a user-facing revocation control, physical device, or AT-speech verification. Neither workspace switching nor a different project's active component is activated in this step.

## Candidate verification

`6304c0dfc1b870bb0869f00f24d26cac10a84d6f`, Docker `ai-harness:v013-6304c0df`, [image ID](./receipts/6304c0df-image.txt). Extract `git archive 6304c0df` with `tar --touch`; stage the pinned offline PlantUML JAR and run `make typecheck IMAGE_TYPECHECK=ai-harness:v013-6304c0df PLANTUML_OFFLINE=1`. The frozen image build and workspace/parity types pass. All [140 Web dist path/hash pairs](./receipts/6304c0df-web-assets.txt) match `9983f36f`; the measured eager size remains 184,315 B under the unchanged 184,320 B cap.

- A [two-case diagnostic overlay](./receipts/overlay.log.gz) on `9983f36f` used the existing emitted-host config copied before the container started, with list reporting and `-g 'real native headless component package'`. It passed before the explicit response-code assertions were added. It is not the frozen replay.
- The [existing runner](../2026-12-12-settings-reload-rejection/run.sh) selects the complete `interaction-live-boundary.spec.ts` on the emitted Server, one worker, zero retries, private network-none container with loopback. **6/6** pass on the frozen candidate with complete [native Playwright outcome](./receipts/browser-report.json.gz). The separate owner command passes **36 Server HTTP, 17 Core component, and seven Web locale** cases. No reference updates and no new CLI result.

EXT-01 remains PARTIAL. The input-triggered browser retirement complements, but does not replace, other reload, session, workspace and trust lifetime evidence. The richer author-defined panel and whole QA-01 matrix remain outside this lot.

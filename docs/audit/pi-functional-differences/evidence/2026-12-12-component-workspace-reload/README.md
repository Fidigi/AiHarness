# Distinguish workspace navigation from installed component retirement

**Bounded EXT-01 evidence.** The previous emitted-browser test already distinguishes a route change between sessions in one workspace from deletion of the owning session. It also checks denial on input after trust withdrawal. This test-only lot adds a different boundary: moving the browser to a different cwd does not move or cancel the live component, whereas explicitly reloading executable resources for that cwd retires the previous generation. No application, trust, reload, or runtime policy changes.

## Exact boundary

The installed package runs an idle command in A with an unsent Unicode draft. B is a separate disposable directory inside the fixture's allowed root. It has a distinct workspace ID and an explicit negative trust decision. The browser opens B's exact conversation and cwd. B has an empty draft, no component or model run, and no new messages; A retains the same live component ID and cwd. A real `POST /api/plugins/reload` addressed to B's exact cwd, workspace ID and session then reports a committed generation. This does not grant B trust. A's pending command settles as cancelled; the original frame rejects late input with `404 TERMINAL_COMPONENT_NOT_FOUND`. Browser Back restores A's exact route and draft without resurrecting the frame. The trace records one additional disposal, no late key delivery and no model dispatch. Fixture cleanup deletes B's test conversation/directory and reloads A so the existing package-withdrawal control can run.

| Profile | B after reload | Back to A |
|---|---|---|
| EN dark 1440×900 | [Separate workspace](./captures/en-dark-1440-other.png) | [Draft restored](./captures/en-dark-1440-return.png) |
| FR light 390×844 | [Separate workspace](./captures/fr-light-390-other.png) | [Draft restored](./captures/fr-light-390-return.png) |

The reviewed EN dark desktop frame shows B's untrusted-project warning and blank composer; on FR light mobile the Sidebar is closed and the long cwd is truncated in the heading. Both returned frames show A's original draft and no dialogue. The network-none fixture displays an offline banner while the loopback API remains reachable. The cases use real browser navigation, not a settings or workspace-picker click; the explicit reload travels through the authenticated loopback API. The workspace root and nested directory are not two independent Git projects, and this does not establish coexistence of multiple executable generations or passive retirement at navigation. No AT-speech, physical-device, registry or foreign ABI claim.

## Verification

Frozen `23cfeab885204882e6e125033e6df1711c3b8fd9`, Docker `ai-harness:v013-23cfeab8`, [image ID](./receipts/image.txt). Extract `git archive 23cfeab8` with `tar --touch`; stage the pinned offline PlantUML JAR and run `make typecheck IMAGE_TYPECHECK=ai-harness:v013-23cfeab8 PLANTUML_OFFLINE=1`. All [140 Web dist path/hash pairs](./receipts/web-assets.txt) match `6304c0df`; the product bytes and existing 184,320 B eager cap are unchanged.

A [two-case overlay](./receipts/overlay.log.gz) on `6304c0df` used the same emitted-host config and `-g 'real native headless component package'`. It is separate from the frozen replay, which uses the [existing runner](../2026-12-12-settings-reload-rejection/run.sh) and the entire `interaction-live-boundary.spec.ts`, one worker, zero retries, private network-none container with loopback. Nothing is copied into a running server. The frozen build and workspace/parity types pass; the [browser report](./receipts/browser-report.json.gz) has six expected, no unexpected, flaky or skipped cases. The separate owner command passes 36 source HTTP, 17 Core component and seven Web locale cases. Neither run updates references or supplies new CLI runtime evidence. EXT-01 remains PARTIAL; richer author-defined panels and the whole QA-01 matrix remain outside this lot.

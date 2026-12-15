# Native command component before installation and after admission — 2026-12-13

**Bounded EXT-01 / QA-01 evidence.** Test-only candidate `c75eaead2a9571b2df7cd8913eda7004d63ca434`. The existing installed-package journey began after executable reload and already tested removal/retirement. It now creates the exact conversation before installation, without first loading the local package. A local staged source directory is not an installed package or command registration.

1. On the exact saved conversation, stage a Unicode draft and attempt the command through the actual Server command endpoint. Before installation it returns HTTP 404 with `Extension command not found`. The exact session state has no component, model run or journal messages. The browser has no modal and retains the URL, draft and composer focus. This refusal uses `page.request`, not a slash submission: it does not assert how the composer handles unknown slash text.
2. Install only the disposable local project package, then explicitly commit `/api/plugins/reload` for the same cwd, project and session. A document reload preserves the exact address and draft without opening a component. The existing browser command submission then opens the native blocking component; input, literal rendering, completion and cancellation assertions stay intact.
3. The existing retirement witness still distinguishes package removal from executable reload. The pending component survives catalogue removal alone. After reload the frame is absent, late input and a new command return 404, and there is no model POST or message publication. Intermediate native rejection, peer deletion, workspace change and trust withdrawal assertions are unchanged.

| Profile | Before installation | Admitted and invoked | Withdrawn and reloaded |
| --- | --- | --- | --- |
| EN dark 1440×900 | [Idle draft](./captures/en-dark-1440-not-installed.png) | [Component](./captures/en-dark-1440-component.png) | [Returned draft](./captures/en-dark-1440-withdrawn.png) |
| FR light 390×844 | [Idle draft](./captures/fr-light-390-not-installed.png) | [Component](./captures/fr-light-390-component.png) | [Returned draft](./captures/fr-light-390-withdrawn.png) |

Reviewed the six frozen images: no panel before installation or after retirement; the active frame is fully visible with focused input and literal author text. The French layout wraps the literal output, with a localized Cancel label. The fixture's offline indicator appears in the idle states even though loopback HTTP is available. These are native present/absent checkpoints for one existing command component, not equivalent interactions against Pi Web, physical keyboard/touch, AT speech or a plugin-present/absent cross-product matrix. The initial install-to-reload interval is not separately exercised for command dispatch here.

## Verification

- Retained-image overlay `45535212` with only the changed spec and the [existing emitted-host config](./component-package.config.ts): **2/2** installed cases. Frozen candidate, same host, entire owning file: **6/6**, one worker, zero retries, network-none with synthetic credentials and loopback. `run.sh browser` is the frozen command; add `-g 'real native headless component package'` for the overlay. Separate logs, exits and JSON reports are in `receipts/`.
- `run.sh owner` on the frozen image: **36 HTTP**, **17 Core** and **7 Web** in their distinct files; no new CLI result.
- Freeze `git archive` + `tar --touch`; stage offline `build-inputs/plantuml.jar` SHA-256 `71972b58fe9208a78bbed614c806042b8404ca5f24022581d986bd9a1cc9463e`. `make typecheck IMAGE_TYPECHECK=ai-harness:v013-c75eaead PLANTUML_OFFLINE=1` passes image build and types. [Image ID](./receipts/c75eaead-image.txt), [140 Web dist entries](./receipts/c75eaead-web-assets.txt) byte-identical to `45535212` (same 184,320 B eager output).

No product, trust, baseline or quota changes; no failed verification command in this lot. EXT-01 and QA-01 stay PARTIAL. The richer author-defined Web panel, wider overlap and settled product qualification remain separate.

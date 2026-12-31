# Native Extension and Embedding Contract v1

> **Navigation:** Read [`project-map.md`](../../project-map.md) first. Loader/security details remain in [extensions](./extensions.md); this file owns the EXT-01–EXT-04 host/adaptation map.

## Focused Reading

Load only the subtopic relevant to the change; the original sections are preserved in these files.

| Topic | Scope |
|---|---|
| [Terminal Components](./terminal-components.md) | This topic owns the focused sections below, extracted from the native-extension-contract reference |
| [Host Control](./host-control.md) | Owns explicitly scoped extension message control, host adapters, passive activity and cached context |
| [Provider Hooks](./provider-hooks.md) | Owns extension provider overlays, explicit OAuth registration and scoped transport/header observations |
| [Command And Presentation](./command-and-presentation.md) | Owns extension command navigation, request-local editor intents, draft operations and display-only rendering |
| [Events And Packages](./events-and-packages.md) | Owns native semantic events, bounded triggers and package/resource adaptation, including publisher acknowledgement |

## Overview

AiHarness is an independent product: Core API 2, extension API 1 and journal schema 2 are separate contracts. Import only the public `@ai-harness/core` root. JavaScript/TypeScript support does not imply foreign extension, SDK, RPC, file or renderer compatibility. Import native objects through the public root only.

[IMPORTANT] Check the host-specific contracts and tests below before assuming a capability is available. A writable `SessionManager`, SDK facade or focused component does not grant current-host control. Native equivalence does not grant new credential/default writes, arbitrary browser plugin code, a raw global controller or global Server shutdown.

## Main Entry Points

| Path | Responsibility |
|---|---|
| `packages/core/src/extensions/{host-control,host-selection,host-activity,host-context,host-session}.ts` | Explicit scoped actions, selection/activity reads, MCP refresh and capability lifetime binding |
| `packages/core/src/extensions/oauth-provider.ts`, `providers/credentials.ts` | Owned generic OAuth registration and explicit native scoped operations/refresh adapter; no automatic accounts/store |
| `packages/core/src/extensions/{extension-registry,extension-catalogue,execution-hooks,input-hooks,provider-host,provider-transport-hooks}.ts` | Owned registrations, native event vocabulary, scoped provider publication, bounded output/continuation admission |
| `packages/core/src/agent/{terminal-component-host,events}.ts`, Core `extensions/terminal-component-text.ts` | Session/command-owned headless UI, bounded frame/input DTOs and shared control/SGR filtering |
| `packages/core/src/agent/{tool-loop,runtime}.ts` | Shared output/turn/settlement boundaries and typed initial triggers |
| `packages/core/src/{extensions/module-loader,plugins/plugin-service}.ts` | Trusted executable generations and explicit package administration |
| `packages/core/src/sdk/{types,agent-session,resource-loader}.ts` | Explicit embedding, owned lifetimes, passive resource composition |

## Imports, results and UI by host

“Core” below means the same shared loop, not an independent host implementation. A borrowed registry alone does not construct a CLI, command dispatcher, terminal renderer or browser.

| Capability | Regular / fullscreen | Print / JSON | RPC | Server / browser | SDK facade |
|---|---|---|---|---|---|
| Public Core imports, JS/TS factories | Trusted loader | Same loader | Startup loader | Server loader only | Explicit host loader; never automatic |
| `registerOption` | Two-phase argv | Same | Startup argv | No contributed HTTP flags | No argv parser |
| `registerCommand` | Slash dispatch | Positional slash text stays literal | Native extension command dispatch | Native command endpoint | Host invokes registry command explicitly |
| Tool/provider registrations | Core; explicit local builtin overlays and live publication | Same, no command dispatcher | Same | Native Server instances/catalogue; inert Web metadata | Fixed config/instance unchanged; explicit caller-owned single-name `host` graph |
| Text/structured/image/error results | Text-first; images retained, no inline terminal-image promise | Print final text / JSON rich records | Rich native records | Existing inert rich renderer | Owned history/events |
| `registerUI` | Bounded active frames: regular/fullscreen `title` sets the terminal window title; fullscreen `header`, `footer` and `status` target distinct slots. Exact disposal restores native display | No renderer | Use optional `context.ui`, not panels | Run-admitted inert header/status widgets; never invokes terminal-only footer/title or runs callbacks on reads/reconnect | No renderer |
| `context.requestInteraction` | Confirm/select/input/editor dialogs for commands and tools on real TTYs; custom forms cancel | Not supplied | Bounded dialogs/controls, explicit replay | Bounded declarative forms/queue | Runtime handle + respond method; host renders |
| `context.requestTerminalComponent` | Native executable component on real TTYs; shared FIFO/focus and bounded filtered frames | Not supplied | Not supplied | Node headless fallback or [isolated package card](./terminal-components.md#isolated-installed-web-components) for the exact tool or floating command; authenticated revision-bound input | Explicit host composition only, no facade renderer |
| `context.openWebPanel` | Not supplied | Not supplied | Not supplied | Trusted installed command opens a session-owned nonblocking tab, using the same native factory and separate isolated browser renderer | Not provided by the facade |
| `context.hostControl` | Owned idle/custom/queued sends and current-run stop | Owned model-tool sends/stop; positional slash text remains literal | Owned idle/queued/custom sends and current-run stop | Scoped command/model-tool sends and current-run stop in normal Server mode; see below | Explicit `AgentRuntime` composition only; no facade auto-grant |
| `context.hostControl.selection` | Owned current-session model/thinking/tool selection | Owned model-tool selection; no slash dispatcher | Owned passive state and actual model/thinking/tool selection | Owned command/model-tool selection, live physical consumers and canonical inert Web refresh | Explicit composition only |
| `context.hostControl.refreshMcp` | Explicit command/model-tool normal MCP admission | Model-tool/hook admission; no slash dispatcher | Explicit command/model-tool/hook admission | Explicit normal Server command/context admission; browser dispatches native commands only | Explicit runtime + MCP host composition only |
| `before:input` | Source-aware text/image transform or handled before model admission; commands/shell precede it | Same preflight; positional slash text stays literal | Prompt/steer/follow-up and owned user sends before native preparation | HTTP/Web user-input preflight with explicit no-run handled response | `submit` reports handled/started/queued; `prompt` preserves its actual-run return contract |
| `before:provider:request`, `on('provider:transport:response')` / `on('provider:transport:event')` | Native payload fold and accepted-response/decoded-JSON observations | Same foreground pipeline | Same | Node only; no raw transport DTOs in browser | Normal runtime composition; custom transports explicitly propagate public helpers |
| `before:provider:headers` | Privileged Node HTTP/WebSocket model-header fold | Same native model boundary | Same | Node only; browser never receives raw headers | Explicit model-operation composition; normal facade runtime supplies it |
| `before:shell` | Actual operator `!`/`!!` replacement operations | No dispatcher; positional prompts stay literal | Native workspace bash protocol, existing tool pipeline retained | Actual shell API/browser replacement, native inert output | Explicit ShellCommandRuntime composition, not facade auto-grant |
| `context.hostControl.activity` | Passive owned agent/queue snapshot | Passive read from model-tool context; no slash dispatcher | Passive owned idle/busy/queue snapshot | Native command/tool snapshot; inert browser result | Explicit runtime composition only |
| `context.hostControl.editor` | Owned read/replace/insert on the actual draft, CAS revision; no submit | Absent | Absent; existing remote `ui` intents unchanged | No backend editor; optional request-local command draft intent (below) | Explicit Core host composition only |
| `api.registerOAuthProvider` | Owned Node callbacks; explicit `/login` chooser with new-slot confirmation | No interactive chooser; actual Main print transport qualified | Registration; no added auth dispatcher | Explicit Settings enrollment, including addressed isolated choices and private reply; no browser plugin JS or automatic activation | Explicit host composition only; no facade auth discovery |
| `api.registerMarkdownRenderer`, `api.registerMessageRenderer`, `api.registerToolRenderer` | Owned display-only assistant/tool Markdown, exact visible custom-message type and tool call/progress/result; cached native repaint and withdrawal | Registration only; no print/JSON display transform | Registration only; no new RPC view | Normal Node runtime produces [inert display projections](./command-and-presentation.md#correlated-tool-presentation), with no browser callback | Explicit registry/Runtime composition only; facade messages/model/store stay raw |
| `api.registerShortcut` | Owned native key callbacks, native/user bindings and modal/interrupt controls win | Registration only; no keyboard dispatcher | Registration only | Node registration, no browser key listener | Explicit caller dispatch only |
| `context.hostControl.context` | Cached base prompt/native context estimate and admitted window | Model-tool read, no new slash dispatcher | Cached native context read | Scoped command/tool read; inert result only | Explicit Core/runtime composition, no facade controller auto-grant |
| `context.hostControl.session` | Command-only new/switch/tree/clone/entry-fork selection, same workspace; native draft restore | Absent; no slash dispatcher | Command-only new/switch/tree/clone/entry-fork selection; inert selected-text result | Opt-in command can switch only its own view, optionally creating a new/independently cloned same-workspace session; no global active session | Explicit Core command composition only; no facade grant |
| `context.ui` | Absent | Absent | Plain-text status/widget/title/editor intents | Absent | Absent |
| Executable reload | Explicit `/reload` or command-only owned `{kind:'reload'}` | Restart | Restart; settings reload is not executable reload | Shared administrator reload; separate command-only owned `{kind:'reload'}` for one idle session | Explicit owner-managed loader; facade resources are Markdown only |

No arbitrary extension React, HTML, host DOM/CSS injection, foreign peer aliases or private Core subpath aliases. Only the explicit [installed Web component](./terminal-components.md#isolated-installed-web-components) adapter admits packaged browser code, in isolation. Check optional context methods before use. A JS `api.on`/`api.before` registration with an unknown or foreign name throws; TypeScript rejects it. Retained APIs cannot register commands/tools/providers/UI/listeners/hooks after unload. Factory failures remove partial registrations. Node imports/effects are privileged and not rolled back.

[IMPORTANT] The Core lifecycle, command/tool/hook ownership, regular/fullscreen terminal adapter and Server/Web headless delivery below are implemented. Web idle-command UI is independent of model execution; it creates no fabricated run or LLM request. Do not infer browser execution authority from text callbacks or declarative dialogs; the installed Web component is a separate adapter and admission.

## Embedding adaptation recipes

Use `createAgentSession` with explicit cwd/provider/trust; add `JsonlSessionStore` plus `{kind:'resume',id}` only for wanted persistence. Borrow a preconfigured registry for hooks/tools, and an explicit resource loader for Markdown. Constructor and reads do not discover executable/auth/MCP/model resources. Select models with idle `setModel`; provider switching requires a new explicitly bound group. Use `steer`/`followUp`/`clearQueue` during active work, `fork`/`branchBefore`/`clone` while idle, supplied-summary `applyCompaction` and an explicit summarizer for automatic compaction. Await `stop()` then `wait()`, and dispose every child handle; only the last closes group-owned resources. Never close caller stores/providers/registries or another handle's leases. See [complete SDK reference](../../../../packages/core/src/sdk/README.md).

Unsupported facade operations are not synthesized: automatic configured/persistent startup, executable/MCP/auth discovery, provider switching, custom React/terminal components, shell/HTML export, cross-process admission and arbitrary payload-ID remapping. Public negative declaration consumers enforce native names/options rather than relying on signature similarity.

## Associated Tests

- Owned OAuth: Core `extensions/oauth-provider.test.ts` and `providers/credentials.test.ts` cover inert descriptors, captured callbacks/scope, trusted admission, ignored work/disposal/replacement, login UI retirement, secret enrollment/reentry, issuer rejection, encrypted CAS/newer writer and native issuer isolation. CLI `cli/fixtures/extension-oauth-native.mjs` runs through emitted `cli/extension-execution-process.test.ts` and genuine installed Main; Server `api/extension-execution-http.test.ts` independently exercises native authenticated HTTP/key mapping/token redaction/passive state. Existing public SDK and emitted Server controls remain regressions, not OAuth facade/browser/Server-distribution evidence.

- Server/Web Markdown: `agent/runtime-host-control.test.ts` covers explicit opt-in, passive snapshots, exact durable IDs/source edits, withdrawal, instance separation and bounds/eviction. Server `api/{extension-execution-http,typescript-extensions-process}.test.ts` distinguishes authenticated source from emitted Node/HTTP behavior; Web `components/markdown-snapshot.test.ts` validates scoped bounded inert maps. Real `e2e/extension-execution-live.spec.ts` Markdown scenario separately covers tool/assistant DOM, unchanged raw/model data, passive cold restoration and withdrawal with no extra model POST. SDK/installed Main remain explicit/unchanged-boundary regressions.

- Display-only Markdown: Core `extensions/markdown-renderer.test.ts`, registry/ownership and copied SDK consumers; CLI `tui/{fullscreen-ui,terminal-ui}.test.ts` plus focused emitted/installed Main Markdown cases. They distinguish original source/export/context from owned revision caches, passive replay from active callbacks, tool-result presentation from model transformation, cancellation fallback from lost native interruption output and raw fallback from limit relaxation. Runtime/authenticated HTTP owners are regressions, not browser renderer receipts.

- Owned reload: Core `extensions/host-session.test.ts`, CLI `commands/handler.test.ts`, `rpc/rpc-host-control.test.ts`, module-loader regressions and reused emitted Main reload scenarios in `cli/extension-execution-process.test.ts`; genuine installed reload cases retain the five-second deadline. Tests distinguish native operation admission from generation commit, rejected imports from self-unload, accepted work/reservation lifetime from old-context renewal, current busy/ready frames from cached transcript output, and zero pre-next-prompt dispatch from a custom-provider-only counter.

- Native editor/shortcuts: Core `extensions/{host-editor,shortcuts}.test.ts`, actual command/tool bindings, CLI `tui/{editor-state,fullscreen-input,terminal-interactions}.test.ts`, `utils/hotkey-view.test.ts` and reused native Main control/process probes. Tests distinguish revision ABA and inert persistent drafts from submission, ignored callback cancellation from forced Node termination, real modal suspension/native key precedence and disposal from a UI-only mock.

- Passive catalogues: `extensions/extension-catalogue.test.ts` and existing context/ownership/runtime owners; actual Main/RPC context fixtures, Server `api/{extension-execution-http,typescript-extensions-process}.test.ts`, model catalogue owner, copied public declarations/SDK probe and host-control Chromium journey. Tests distinguish source-map/Server invalidation and cached unknowns from discovery, exact aliases/default descriptors from private argv values, and getter-free immutable reads from execution.

- Command navigation: Core `extensions/{host-session,host-control-ownership}.test.ts` and `sessions/session-navigation-ordering.test.ts` (final queued authorization/stamp/cancellation), CLI `commands/{handler,session-management}.test.ts`, `rpc/{rpc-host-control,rpc-controller}.test.ts` and native Main/RPC control fixtures reused through emitted/installed execution owners. Tests separate actual next-prompt destination, durable restart, command-only authority, foreign-child/workspace refusal and late-check withdrawal from store rollback. Fork coverage additionally distinguishes independent before-user copies/selection and inert draft restoration from same-journal branching, veto/unload, final admission, preserved source/raw descendants and post-fork actual model context.

- Cached context: `extensions/host-context.test.ts`, reused `host-control-ownership.test.ts`, `agent/runtime-host-control.test.ts` and public consumer; native Main/RPC control fixtures, Server `api/{extension-execution-http,typescript-extensions-process}.test.ts` and the actual host-control Chromium journey. Tests distinguish passive snapshots from model preparation, accepted context from billed usage, final authorization/foreign-child/retained-owner refusal and explicit SDK composition.

- Summary/compaction: Core `sessions/session-compaction-manual-admission.test.ts` and `extensions/provider-transport-hooks.test.ts`, native RPC host-control, CLI lifecycle/transcript, Server HTTP lifecycle/emitted process and actual wire fixtures. They distinguish final authorization refusal/cancellation, selected summary context, nonretryable folds and real auxiliary JSON/redaction from unbound calls.

- Native wire stages: Core `extensions/provider-transport-hooks.test.ts`, `providers/{provider-websocket.integration,bedrock-converse-stream}.test.ts`, original profile owners and copied `sdk/public-consumer.test.ts`; shared SDK `sdk/fixtures/provider-transport-probe.mjs` additionally runs through genuine installation. Reused actual CLI/RPC/HTTP/emitted Server/Chromium probes now assert transmitted payload plus response/raw-event receipts.

- Actual headers: Core `extensions/provider-transport-hooks.test.ts`, native network/WebSocket and copied `sdk/public-consumer.test.ts` owners; CLI `cli/fixtures/extension-provider-headers.mjs` through emitted and genuinely installed print/JSON/RPC/regular/fullscreen; Server `api/extension-execution-http.test.ts` and the separate real browser `Settings wire` journey.

- Scoped provider publication: Core `extensions/provider-host.test.ts`, catalogue/SDK/public-consumer/prestart owners, Main handler and emitted execution/state fixtures, authenticated HTTP/emitted Server and real browser model-input journey.

- Source-aware input: Core `extensions/input-hooks.test.ts`, runtime host-control/SDK execution/public-consumer/prestart owners; actual CLI execution fixtures, RPC host-control/controller/server owners; Server HTTP/emitted/queue owners; five genuine installed CLI/SDK probes and the real browser package journey.

- Explicit MCP refresh: Core control/ownership/runtime owners, CLI `cli/mcp-resources-process.test.ts` and `cli/extension-execution-process.test.ts`, RPC `rpc-host-control.test.ts`, Server `api/{mcp-content-http,typescript-extensions-process}.test.ts`, four genuine installed Main/RPC consumers and the real host-control browser journey distinguish normal stdio admission from model work, passive reads, policy refusal and stale handles.

- Server `api/typescript-extensions-process.test.ts` direct scenario: separate emitted Server/Core host-control effects and restart; existing manifest/package discovery cases are reused, not credited as separate control journeys.
- Core `agent/runtime-host-control.test.ts`, existing runtime queue/prestart/settlement owners, Server `api/extension-execution-http.test.ts` and real `e2e/extension-execution-live.spec.ts`: distinct explicit-runtime, actual HTTP and actual browser host-control effects/retirement/provenance. These do not prove CLI/RPC or a genuinely installed/emitted Server control adapter.
- Core `extensions/host-control.test.ts` and `extensions/host-control-ownership.test.ts`: explicit immutable/copy-before-await admission, bounded validated messages, fresh authorization/cancellation/late errors, actual registered command/tool/hook ownership, unsubscribe/caller abort, independent owners, stale generations, scope refusal and context-patch authority preservation. Existing `sdk/public-consumer.test.ts` independently exercises copied emitted public runtime/declarations and rejects process/runtime/foreign authority; no actual model/queue/stop or installed-host adapter is inferred.

- Core `plugins/package-release-notes.test.ts` and `plugins/plugin-service.test.ts`: numeric windows/downgrades, fenced inert publisher text, four resource kinds, native scope/filter selection, fresh trust, optional/custom/unsafe files, temporary/configured sources, bounds/truncation and no passive writes/processes. Existing `sdk/public-consumer.test.ts` separately checks read/baseline/ack APIs and positive/negative declarations through copied emitted Core, not pack/install. CLI `cli/package-release-notes.test.ts` verifies output-before-ack/failure/condensation; `cli/terminal-interactions-process.test.ts` separately proves both real emitted PTYs plus print/JSON/RPC silence. Server `api/extension-execution-http.test.ts` and `e2e/extension-execution-live.spec.ts` independently prove actual HTTP admission/stale refusal and real browser consultation/cold unread/explicit ack/downgrade/inertness.

- Core `agent/terminal-component-host.test.ts`, Server `api/extension-execution-http.test.ts` and `api/typescript-extensions-process.test.ts`: shared capacity, passive frames, revisions/batches, trust/allowed roots, epoch/late factory/shutdown, idle zero-model operation, real model-tool UI, stop/disconnect/delete/reload and emitted Server lifecycle; `e2e/interaction-live-boundary.spec.ts` separately proves actual browser command dispatch, native key/paste input, cold reconstruction, resize, inert output and withdrawal.

- Core `extensions/terminal-component-ownership.test.ts`: actual registered command/tool component retirement, invocation settlement, same-ID replacement, independent owners, tool/caller abort, host-capability preservation, hook unsubscribe/signal/context-patch ownership and absent-host behavior; copied emitted public-consumer runtime/declarations independently exercise the optional requester.
- Core `extensions/terminal-component.test.ts`: explicit component lifecycle, frozen/detached frames, input/resize, completion, owner/operation abort, late factory cleanup/rejection, fixed failures and reentrancy. Existing `sdk/public-consumer.test.ts` additionally exercises the new root export and positive/negative declarations through copied emitted Core outside the checkout; this is not a pack/install or host renderer receipt.

- `extensions/execution-hooks.test.ts` under Core: order, output ownership, invalid/accessor/foreign names, abort/unload/unsubscribe and stale registration refusal.
- Core `sdk/{execution-hooks,public-consumer,session-branch-hooks,session-compaction-lifecycle,prestart-lifetime}.test.ts`: typed custom starts, bounded continuation, resume/copy state, stop/reentrancy, borrowed ownership and external emitted declarations/runtime.
- `packages/cli/src/cli/extension-execution-process.test.ts` and `tests/functional-parity/installed-executable.test.ts`: actual print/JSON/RPC and regular/fullscreen PTYs, authentic usage, persisted custom triggers and original-ID results; genuine pack/install/PATH consumer reruns the same probe.
- `packages/server/src/api/extension-execution-http.test.ts`: loaded extension, actual authenticated HTTP/replay/JSONL and passive inventory; `e2e/extension-execution-live.spec.ts` separately verifies actual browser output/continuation, cold reload and inert script-shaped text; `e2e/interaction-live-boundary.spec.ts` protects inert browser dialog response/cancel.
- CLI `tui/terminal-interactions.test.ts`, `cli/terminal-interactions-process.test.ts` and the installed-executable terminal subset: confirm/select values, queue/update/deadline/withdrawal, real commands/direct tools/model tools, preserved drafts, paste refusal, interrupts and shutdown on regular/fullscreen PTYs.
- Core `plugins/plugin-service.test.ts` separately executes pinned real npm/pnpm/Bun against loopback registries and disposable Git repositories: prebuilt/compiled resources, ordinary dependencies, omitted peers/dev files, exact emitted Core identity, actual CLI output, failed/cancelled builds and successful recovery. Test tools are not bundled production managers.
- Core `plugins/plugin-service.test.ts`, CLI `cli/typescript-extensions-process.test.ts` / `rpc/rpc-server.test.ts` / `resources/resource-manager.test.ts` / `cli/theme-sources-process.test.ts` and Server `api/npm-settings-http.test.ts` cover configured/temporary resolution and their native consumers as well as best-effort startup versus strict package-metadata rejection, real tool replacement/withdrawal and in-flight authority. CLI `extension-session-state-process.test.ts`, other module/selector/alias/resource tests and `e2e/settings.spec.ts` retain their separate native boundaries. Test presence alone is not an executed audit receipt.

## Common Changes

- Add a hook in `extension-registry.ts` and `execution-hooks.ts`, root exports, shared loop boundary, positive/negative declarations and real-host probe; preserve authentic metadata/accounting and physical settlement.
- Change host/UI/resource support only with the owning CLI/Server/Web adapter and its separate process/HTTP/browser evidence; never infer a renderer from Core registration.

## Related Domains

- [Extensions](./extensions.md) — loading, ownership, packages and interactions.
- [Session SDK](../sessions/session-sdk.md) — facade lifetimes and borrowed resources.
- [Native runs](../sessions/run-lifecycle.md) — settlement, queues and rich results.

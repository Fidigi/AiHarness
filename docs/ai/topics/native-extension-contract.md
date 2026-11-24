# Native Extension and Embedding Contract v1

> **Navigation:** Read [`project-map.md`](../project-map.md) first. Loader/security details remain in [extensions](./extensions.md); this file owns the EXT-01–EXT-04 host/adaptation map.

## Overview

AiHarness is an independent product: Core API 2, extension API 1 and journal schema 2 are separate contracts. Import only the public `@ai-harness/core` root. JavaScript/TypeScript support does not imply foreign extension, SDK, RPC, file or renderer compatibility. Import native objects through the public root only.

## Main Entry Points

| Path | Responsibility |
|---|---|
| `packages/core/src/extensions/{extension-registry,execution-hooks}.ts` | Owned registrations, native event vocabulary, bounded output/continuation admission |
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
| Tool/provider registrations | Core | Core | Core | Server executes; browser sees inert DTOs | Borrowed preconfigured registry; provider identity remains factory-bound |
| Text/structured/image/error results | Text-first; images retained, no inline terminal-image promise | Print final text / JSON rich records | Rich native records | Existing inert rich renderer | Owned history/events |
| `registerUI` | Fullscreen text panels only | No renderer | Use optional `context.ui`, not panels | Server text widgets | No renderer |
| `context.requestInteraction` | Confirm/select/input/editor dialogs for commands and tools on real TTYs; custom forms cancel | Not supplied | Bounded dialogs/controls, explicit replay | Bounded declarative forms/queue | Runtime handle + respond method; host renders |
| `context.ui` | Absent | Absent | Plain-text status/widget/title/editor intents | Absent | Absent |
| Executable reload | Explicit `/reload` | Restart | Restart; settings reload is not executable reload | Explicit resource reload, same-cwd rollback / failed-workspace retirement | Explicit owner-managed loader; facade resources are Markdown only |

No arbitrary extension React, HTML, DOM, CSS, client scripts, custom terminal components, foreign peer aliases or private Core subpath aliases. Check optional context methods before use. A JS `api.on`/`api.before` registration with an unknown or foreign name throws; TypeScript rejects it. Retained APIs cannot register commands/tools/providers/UI/listeners/hooks after unload. Factory failures remove partial registrations. Node imports/effects are privileged and not rolled back.

[IMPORTANT] The table and exclusions above describe current implementation, not an accepted permanent limit on terminal components. On 2026-11-24 the user approved native executable terminal components with Server-side headless adaptation for Web, explicitly without importing Pi components; see [audit §38](../../audit/pi-functional-differences/AUDIT-1.md#38-plg-10--ext-01--approved-native-executable-terminal-components). The explicit Core lifecycle primitive below is implemented; extension-context admission, terminal/headless adapters and host qualification remain pending. Do not claim this capability from existing text callbacks or declarative dialogs, or infer permission to run plugin code in the browser.

## Explicit executable component lifecycle (Core only)

`TerminalComponentSession<T>` and its types are exported from the public Core root. The caller explicitly supplies a factory, positive safe-integer `{columns, rows}`, an owner/operation `AbortSignal` and `onInvalidate`. The factory receives a frozen `{signal, requestRender, complete}` context and may return a component asynchronously. The component supplies synchronous `render(size): readonly string[]`, optional `handleInput(data: string)` and `dispose()`. These are native contracts, not Pi TUI/theme/keybinding aliases.

The host schedules renders: `needsRender`, `render()`, `input(data)`, `resize(size)` and `close()` expose no terminal or browser transport. Frames contain detached frozen lines/dimensions. Consumed input returns true even if its handler completes or fails, preventing replay into a conversation editor. `result` resolves once to completed/value, cancelled or failed with fixed `TERMINAL_COMPONENT_FAILED`; exceptions are not exposed. Completion/close/abort retire callbacks and invoke disposal once. `ready` resolves on mount or settlement even when a cancelled factory ignores abort; any late component is disposed without mounting. This withdraws authority, not privileged Node execution or external effects.

[IMPORTANT] This primitive neither loads extensions nor binds registry unload or authenticates client input. Hosts must bind fresh authorization and owner/operation lifetime, enforce frame/input/queue limits, redact/admit output before I/O, choose style/key semantics and own focus, scheduling and reconnect. Invalidation is a notification, not an automatic render loop; hosts defer work and apply backpressure, using `needsRender` for reentrant dirty marks. No hard preemption, sandbox, ANSI/HTML permission, terminal support or Web headless delivery follows from the Core export alone. Existing support-table exclusions remain current.

## Semantic event map

| Native surface | Meaning and authority |
|---|---|
| `on('session:*'/'message:*'/'compaction:*')` | Explicit named lifecycle observations via attached manager; concurrent/error-isolated, not transformations. SDK borrows only branch/summary/compaction admission, not another host's lifecycle binding |
| `on('agent:*'/'provider:call:*'/'tool:*')` | Existing host observations, not foreign event aliases or a complete typed transcript. Core runtime journal is the SDK/Web run event source |
| `before:agent` | Initial input/provider transform; runtime supplies readonly user/custom trigger and startup signal. Direct legacy callers may omit trigger/signal; absent trigger means user |
| `before:provider` | Per-request context transformation (`messages`) and options; final bounded/redacted payload validation and loadout recording remain authoritative. Does not rewrite the journal |
| `before:tool` / `before:model` | Selected tool input/context or specialized request transformation, with existing authorization/capability rechecks |
| `before:message` | After provider completion/accounting, before assistant publication: return `{content}` only. Cannot rewrite reasoning, tool calls, model, usage or source |
| `before:tool:result` | Top-level selected result after execution, before persistence/model delivery: return a partial `{result:{content?,structuredContent?,blocks?,isError?,details?,usage?}}`. Omitted fields retain their prior values; replacing content clears stale structured content unless explicitly replaced. Details are bounded inert JSON, persisted as `metadata.details`; normalized usage replaces tool accounting. Neither field grants activation/store authority. Nested calls retain their ordinary tool hooks; no separate post-result callback is promised for nested records |
| `before:turn:end` | After complete assistant/tool persistence and ordinary turn observation; receives session/round/current trigger/tool count, live context and host signal. Successful logical turns only, not failed transport retries or recovered length attempts |
| `before:agent:settle` | After a tool-free final candidate and turn hook, before logical settlement/queued host follow-ups. Does not replace durable cleanup or `wait()` |
| `before:session:branch/summary/compaction` | Existing ordered cancel-only / output-only bounded admission; see [extension contracts](./extensions.md#ordered-branch-and-summary-admission) |

The `*` groups above are documentation shorthand, not wildcard subscriptions. Actionable turn and settlement boundaries use native `before:turn:end` and `before:agent:settle`, not observational `on('agent:end')`. Context transformation uses `before:provider`; post-message/result replacement uses the two explicit output hooks above. These are semantic adaptations with different payloads and authority, never event aliases.

For the four output/turn/settlement hooks, callbacks run in registration order, with detached public result/trigger/continuation data and frozen top-level event. Context remains an explicitly privileged live capability. Only explicit own-data outputs transform the next handler; undefined keeps the prior value. Unknown keys, accessors, invalid outputs and thrown errors fail closed with fixed diagnostics. False or own `{cancel:true,reason?}` stops the chain. Later callbacks do not run after cancellation. For `before:tool:result` only, handler exceptions/invalid patches emit a fixed value-free `tool:error` diagnostic and continue with the last valid result; other execution-hook errors still fail closed. Registration/removal/unload withdraws unpublished hook work even if a callback ignores its signal; late output cannot publish. This retires authority, not privileged Node execution or admitted storage writes.

Message veto/error fails the run, retains the completed response's authentic usage and failed text evidence, and executes no pending tool calls. Erasing an originally nonempty answer still persists its authentic usage; ordinary empty completions retain the existing no-message behavior. Explicit tool-result veto becomes an error result; handler errors instead preserve the last valid result and run later handlers. Accepted tool usage overrides are persisted/counted once, independently of `details.usage`; original host execution metadata and activation/store provenance remain separate. Turn/settlement veto fails without appending a continuation. Stop remains stopped. Streamed raw text may already have been displayed before a replacement or veto: output hooks are not a streaming secret filter; use the host credential redactor. The regular terminal appends an explicit accepted replacement frame rather than claiming to erase previous lines; fullscreen/history/reload use the accepted content.

## Typed triggers and bounded continuations

`AgentRunTrigger` is `{kind:'user'}` or `{kind:'custom',type}`. Runtime/SDK defaults to user. Explicit custom starts use `prompt(text,{trigger:{kind:'custom',type:'review:check'}})` and persist a native model-visible `custom_message`, not an invented user message. Custom starts accept text only. CLI/RPC/browser initial prompts remain user inputs; extension continuations work in their shared loop without new argv/wire aliases.

A turn/settlement hook can return `{continuation:{type,content}}`; the last defined value wins, and `{continuation:null}` explicitly clears it. A final settlement hook sees the preceding turn continuation. Types match `[A-Za-z][A-Za-z0-9:_.-]{0,127}`; continuation own JSON is bounded to 64 KiB, nonempty text/no NUL. The existing `maxToolRounds` budget includes continuation turns: no recursion, fresh run, reset budget or unserviceable final trigger is appended. Cancellation is checked again inside the manager mutation queue through the additive fourth `appendCustomMessage` admission argument. Already-admitted writes finish.

```ts
import type { ExtensionAPI } from '@ai-harness/core';
export default function review(api: ExtensionAPI) {
  api.before('before:agent:settle', event => event.round === 0
    ? { continuation: { type: 'review:check', content: 'Check the answer once.' } }
    : undefined);
}
```

Terminal confirm/select dialogs use arrows and Enter, with No selected by default for confirmation (`y`/`n` also work). Escape cancels the head dialog, Ctrl+C cancels pending dialogs and interrupts the operation, and Ctrl+D exits with pending requests cancelled. Conversation draft/caret/undo are suspended and restored. Input dialogs accept Enter; editor dialogs use Enter for a newline and Ctrl+S to accept, with optional `output` prefill. Both reuse `EditorState` for grapheme/caret/word/undo edits and bounded three-line text views. Text drafts are limited to 16,384 UTF-8 bytes each, independently of metadata limits below; oversized edits are refused whole with fixed feedback. Editor undo/redo retain the existing per-stack 100-snapshot/1-MiB limits. Bracketed paste inserts inert text without submitting (line breaks/tabs become spaces in single-line input); confirm/select still ignore it. Same-kind updates preserve text/undo; a kind change starts a fresh draft. Updates keep the original deadline/order; close, caller abort, operation settlement and committed reload retire pending work and stale bound requesters. Bounds: 16 requests, 100 select options, 16,384 UTF-8 bytes per string, 128,000 bytes per dialog and 512,000 aggregate bytes. Text is redacted and control-filtered; no executable TUI is admitted. Custom forms and executable renderers remain unsupported; text dialogs are not password fields.

Private durable state uses `appendCustomEntry` and awaited `getActiveBranchEntries`, not factory closure variables or model messages. Restore it from the selected parent path after resume/reload/navigation; related forks preserve selected state, clones remap known IDs, compaction retains pre-compaction private ancestry. Existing state/branch tests cover those distinctions; custom type names are conventions, not tenant isolation. Continuations reuse native v2 entries; no foreign journal import is added.

## Package and resource adaptation

| Resource or operation | Native recipe / boundary |
|---|---|
| Package identity/install | Explicit `package install/check/update/remove` through Core `PluginService`: `npm:`, restricted HTTPS Git or allowed local path; native IDs/state/scopes, no foreign store synchronization |
| Source versions | npm exact/tag/range specifications use the selected npm command. Restricted HTTPS Git uses native `#ref`: branches/tags clone shallowly; full 40/64-hex commit hashes fetch shallowly into a matching SHA-1/SHA-256 repository and check out detached. Verify HEAD before publication; pinned update checks do not query remote refs. Unavailable commits fail without a full-history fallback or replacing saved bytes |
| Dependency policy | User-approved Pi alignment: do not impose `ignore-scripts` in argv/environment; selected npm/pnpm/Bun policy and allow-lists govern execution, including automatic materialization. Suppress peer installation using manager-specific arguments; omitted peer/dev metadata may still be queried for the manager's lock graph. Recognized Git dependency installs omit dev dependencies. Select manager from direct/wrapped literal argv like Pi, rejecting ambiguity. Opaque Git wrappers receive only `install`. Bun metadata checks use `pm view` from its validated owned installation project (the utility requires a manifest), not the workspace. Managed resources stay real/single-linked: pnpm uses hoisted/copy installation and Bun a copyfile backend, without relaxing admission. Scripts are privileged and external effects are not rolled back; real manager/host qualification is distinct from argv adaptation |
| Resource manifest/filter | Only `aiHarness` fields; other namespaces are ignored. Invalid JSON/object metadata falls back to conventional package directories with `PLUGIN_MANIFEST_FALLBACK`; malformed resource-field types are ignored while valid fields remain usable. Per-kind user filters still narrow inventory. Unsafe paths, links, changed files and bounds violations remain fatal |
| Persistent scope selection | Core selects enabled trusted packages by native source identity before resource lookup; project masks the whole global package, including absent/filtered kinds. Disable/untrusted project allows eligible global selection. Catalogue retains installed records; totals use selected resources. Temporary sources form a separate first-ordered set; actual paths deduplicate. CLI/JSON/RPC/Server explicitly classify package files for isolated loading and kind-specific contribution precedence |
| Reversible activation | Keep `enabled` separate from all four resource filters, individually and in groups. Trusted activation versus safe untrusted-project deactivation remains native policy; partial outcomes preserve accepted changes. Web single toggles reuse the bounded group endpoint. Core reload hints include executable peers of the same identity across scopes, even if the toggled package has zero extensions. Catalogue changes do not themselves replace admitted code |
| Suppress discovery / explicit entry | CLI `--no-extensions` preserves explicit `-e`; independent `--no-skills`, `--no-prompt-templates`, `--no-themes` preserve their explicit selections, never bypass trust |
| Skills/templates and arguments | Bounded native Markdown/frontmatter, ordered selectors, existing positional/default argument semantics; expansions return text. No `npx skills add` subprocess adapter |
| Themes | Native JSON terminal palettes; no foreign color-format/CSS or browser-theme ABI promise |
| Collisions and dependencies | Default registrations reject duplicate owned names. Explicit package contribution mode keeps tool/startup-option first registration, exposes colliding commands through numbered invocation names, and selects the last provider definition. Owned layers restore the next eligible contribution on unload and report collisions; hooks remain separately owned. UI/virtual-model/MCP guards retain native rules. Actual paths deduplicate; exact Core root keeps host identity; dependencies/caches remain native |
| Update/reload | Staged install/update with locked state/files rollback; default loader reload restores previous factories on failure. A host may provide `isolatedPackageFiles` to commit healthy package extensions while reporting import/factory errors and retiring previous handlers. Other files and discovery failures retain atomic rejection. CLI/JSON/RPC/Server compose this opt-in; reload responses distinguish `committed` partial generations from rejected ones and expose diagnostics. Update-all commits per package, continues package-specific failures and returns ephemeral `PluginCatalog.updateBatch` outcomes; cancellation stops later targets without undoing committed successes. Exact npm pins (including `v` prefix) skip update-all but allow explicit reinstall; Git keeps its configured ref. Shared invalid execution policy rejects before any batch work. Node effects/dependency caches are not a transaction; SDK loading stays explicit |
| Configured startup/reload | Core `resolveRuntimePackages(settings, options)` restores missing saved records and consumes global/trusted-project `settings.packages`; relative paths use the declaring file. CLI (including JSON/RPC) and Server compose it before discovery; live CLI/Server reload retries isolated failures. Global/project filter layers only narrow manifests; project `autoload:false` narrows an existing global identity, never creates one |
| Declaration/cache ownership | Configuration-backed packages use `package-cache/`, not permanent installed records; `configurationSource` marks read-only catalogue rows. Edit their declarations rather than using installed-record controls. Unreadable active declaration files reject reload; ordinary install failures warn/skip per source |
| Temporary invocation | CLI `-e` accepts native npm/Git or local package directories, keeps cache in `tmp/extensions/`, and adds no durable declaration. Non-pinned npm sources check available versions before replacement; Git refs refresh online. Exact npm versions/immutable cached commits skip refresh. Offline/failed refresh uses usable caches; unselected caches stay inert. CLI resource adapters retain explicit temporary skill/prompt/theme provenance and priority under automatic-discovery suppression. CLI `--offline` and Server `--offline`/`AI_HARNESS_OFFLINE=1` prevent remote package resolution/refresh |
| Restore missing saved installations | `restoreMissingPackages(context)` preserves IDs/filters/enablement, isolates failures and rechecks under the existing installer lock. Missing local sources are diagnosed, not fabricated. Failed missing-record resolution skips that record for this runtime selection without changing saved enablement; later resolution retries. Unsafe metadata kinds/links/bounds still reject reload; ordinary malformed manifest data uses conventional discovery. Cache installation/update reuses staged rollback and selected-manager lifecycle policy |
| Passive inventory | `package list` and authenticated catalogue GET never install, update, import modules or contact npm/Git |

Enabled-package discovery is best-effort at initial startup. CLI/Server executable reload uses `getEnabledExtensionFiles(context, {rejectInvalid:true})` to reject unsafe or over-limit selected inventory; previous same-workspace authority remains on those failures. Ordinary malformed package manifests instead warn and use conventional discovery, which may legitimately select different or no files. Disabled/untrusted records still skip discovery; inventory remains metadata-only. This package policy does not relax standalone module/dependency manifest safety. The Core loader now exposes explicit host-owned `isolatedPackageFiles` for per-file import/factory isolation, and CLI/JSON/RPC/Server compose their selected package files. Non-package and SDK-default loading remains atomic.

## Embedding adaptation recipes

Use `createAgentSession` with explicit cwd/provider/trust; add `JsonlSessionStore` plus `{kind:'resume',id}` only for wanted persistence. Borrow a preconfigured registry for hooks/tools, and an explicit resource loader for Markdown. Constructor and reads do not discover executable/auth/MCP/model resources. Select models with idle `setModel`; provider switching requires a new explicitly bound group. Use `steer`/`followUp`/`clearQueue` during active work, `fork`/`branchBefore`/`clone` while idle, supplied-summary `applyCompaction` and an explicit summarizer for automatic compaction. Await `stop()` then `wait()`, and dispose every child handle; only the last closes group-owned resources. Never close caller stores/providers/registries or another handle's leases. See [complete SDK reference](../../../packages/core/src/sdk/README.md).

Unsupported facade operations are not synthesized: automatic configured/persistent startup, executable/MCP/auth discovery, provider switching, custom React/terminal components, shell/HTML export, cross-process admission and arbitrary payload-ID remapping. Public negative declaration consumers enforce native names/options rather than relying on signature similarity.

## Associated Tests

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
- [Session SDK](./session-sdk.md) — facade lifetimes and borrowed resources.
- [Native runs](./run-lifecycle.md) — settlement, queues and rich results.

# CLI Interface

> **Navigation:** See [`project-map.md`](../../project-map.md) for repository boundaries and Docker validation.

## Focused Reading

Load only the subtopic relevant to the change; the original sections are preserved in these files.

| Topic | Scope |
|---|---|
| [Startup And Authentication](./startup-and-authentication.md) | Owns CLI execution-mode resolution, terminal startup behavior, offline policy, model selection, credentials and standalone authentication/export |
| [Resources And Settings](./resources-and-settings.md) | Owns CLI settings, active tools, MCP and package administration, code mode and instruction composition |
| [Automation Contracts](./automation-contracts.md) | Owns CLI JSON events, JSONL RPC and native command framing |

## Overview

`ai-harness` has two interactive terminal renderers, a final-text print path, a one-shot JSONL event path, and a bidirectional JSONL RPC path. All execution modes reuse Core provider hooks, bounded retry, persistence, active-tool selection, and the multi-turn tool loop. RPC adds a typed command/response and asynchronous event adapter; the former `method`/`params` engine has been removed.

Conversation persistence follows [`sessions.md`](../sessions/sessions.md), while extension hooks follow [`extensions.md`](../extensions/extensions.md). The built-in workspace tools are implemented once in Core and registered by both CLI and server startup. Core also owns package installation/state/inventory, model catalogue assembly/discovery/resolution, bounded all/one-at-a-time steering and follow-up scheduling, direct shell parsing, bounded process execution, cancellation, replay and command persistence; the CLI, RPC and Web/Server surfaces provide presentation or transport adapters around those contracts. Instruction discovery, system-prompt composition, protected-resource inventory and exact/inherited allow/refuse trust decisions likewise live once in Core and feed CLI plus Web/server adapters. The [public contract policy](../../../contributors/en/public-contract-policy.md) defines compatibility and the independent golden harness for these surfaces.

The [versioned CLI invocation contract](./cli-invocation-contract.md) records native command/option/output differences and the bounded `CLI-01` acceptance surface; this reference remains the detailed native usage guide.

## Architecture

```text
packages/cli/src/index.ts
  |-> package command -> Core PluginService -> shared plugins.json
  |-> mcp command -> Core inventory/mutations/Test -> shared mcp.json
  |-> auth command -> passive Core credentials / explicit bounded device flow
  |-> export command -> selected Core JSONL projection / existing renderer + atomic writer
  |-> Core model catalogue -> startup selection / --list-models / scoped cycling
  |-> Core instruction resolver -> composed provider system prompt
  |-> --mode rpc / --rpc -> rpc/rpc-server.ts
  |-> --mode json -> versioned JSONL event encoder
  |-> --print or redirected stream -> final-text print execution
  `-> terminal mode -> regular readline OR fullscreen raw input
         |-> active Enter / Alt+Enter -> Core AgentMessageQueue -> next turn/task
         |-> lone Escape -> active-operation cancellation + queued-input restoration
         |-> ! / !! -> CLI shell adapter -> Core ShellCommandRuntime
         `-> resource/command dispatch -> Core runToolLoop + McpSessionHost -> provider
```

## Main Entry Points

| File | Responsibility |
|---|---|
| `packages/cli/src/index.ts` | Startup, modes, sessions, trust, resources, hooks, streaming and shutdown |
| `packages/cli/src/cli/args.ts` | Strict option parsing, help/version, redirected-mode resolution and bounded stdin |
| `packages/cli/src/cli/tool-selection.ts` | CLI-only name/star-pattern expansion and ordered exact adjustments into concrete Core allow/deny lists |
| `packages/cli/src/cli/startup-display.ts` | Validated quiet/header/full startup presentation and process-only verbose precedence |
| `packages/cli/src/cli/offline-mode.ts` | Process-only offline environment snapshot; authoritative CLI flag composition |
| `packages/cli/src/cli/json-output.ts` | Versioned session header plus agent/message/tool/retry/compaction JSONL encoding with guarded stdout |
| `packages/cli/src/cli/shell-controller.ts` | Interactive `!`/`!!` trust, streaming, cancellation and TUI adapter |
| `packages/cli/src/cli/model-list.ts` | Configured-provider `--list-models` metadata table and fuzzy filtering |
| `packages/cli/src/cli/package-command.ts` | Strict top-level package parsing, scopes, filters and Core service adapter |
| `packages/cli/src/cli/{provider-auth-command,export-command}.ts` | Strict standalone credential metadata/device login/local logout and trusted explicit session export before agent startup |
| `packages/cli/src/security/{oauth-device,kimi-login,anthropic-login,openrouter-login,oauth-loopback}.ts`, `packages/core/src/providers/{oauth-device,kimi-coding-oauth}.ts` | CLI environment/re-export adapter over the Core bounded device client plus guarded native Kimi login and persisted issuer/live resolution, independent of storage label |
| `packages/cli/src/cli/{mcp-command,mcp-oauth-command}.ts` | Thin top-level configuration/hidden/per-tool exposure and explicit OAuth login/logout adapters over Core MCP contracts |
| `packages/core/src/mcp/{session-host,oauth-provider-factory,oauth,oauth-flow}.ts` | Persistent per-session stdio/HTTP connections, passive encrypted OAuth use/refresh, detached explicit OAuth flows, and direct tool declarations/invocation shared by CLI, RPC and Web |
| `packages/cli/src/providers/configured-providers.ts` | Shared interactive/print/JSON/RPC provider environment and startup model resolution |
| `packages/cli/src/sessions/startup-session.ts` | New/continue/resume/open/fork/exact-ID/name selection and session-directory precedence |
| `packages/cli/src/commands/handler.ts` | Built-in command registry and execution context |
| `packages/cli/src/agent/{tool-loop,provider-turn}.ts` | Thin re-exports of Core execution primitives |
| `packages/core/src/tools/{workspace-tools,tool-selection}.ts` | Shared, workspace-bounded coding tools and active-tool policy used by CLI and Web execution |
| `packages/core/src/tools/{process-execution,shell-command-runtime,shell-input}.ts` | Shared filtered process execution, direct shell lifecycle/persistence and browser-safe `!`/`!!` parsing |
| `packages/core/src/prompts/prompt-input.ts` | Bounded, workspace-safe text/image `@file` ingestion |
| `packages/core/src/prompts/instruction-context.ts` | Bounded instruction hierarchy, trust-separated system files, text-or-file overrides and prompt composition shared with Server |
| `packages/core/src/config/agent-settings.ts` | Validated agent settings layers, migration, merge/global-only policy, provenance and shared value resolvers |
| `packages/core/src/providers/model-catalog.ts` | Non-secret catalogue assembly, bounded discovery, exact/fuzzy lookup, thinking suffixes, ordered glob scopes and protocol descriptors |
| `packages/core/src/plugins/plugin-service.ts` | Shared npm/Git/local package lifecycle, locked state, filters and sanitized resource inventory |
| `packages/cli/src/tui/terminal-ui.ts` | Regular readline output, help and streaming writer |
| `packages/cli/src/tui/fullscreen-{ui,input}.ts` | Alternate-screen rendering and raw-mode line editor |
| `packages/cli/src/tui/{mode,theme-manager}.ts` | Mode precedence and built-in/custom themes |
| `packages/cli/src/utils/{keybinding-manager,keybinding-config,keybinding-source,terminal-actions,keypress-gate,hotkey-view}.ts` | Data-only bounded configuration, literal trusted source, declarative actions, pre-native dispatch and passive view |
| `packages/cli/schemas/{keybindings,theme}.schema.json`, `packages/cli/scripts/copy-assets.mjs` | Runtime-documented keyboard/palette grammar and byte-exact installed schema assets; [Core palette authority](./themes.md#shipped-palette-schema) remains separate |
| `packages/cli/src/rpc/{rpc-server,rpc-controller,rpc-extension-ui}.ts` | Strict-LF dispatch, state/queue/session commands and extension-dialog bridge |
| `packages/cli/src/resources/resource-manager.ts` | Markdown prompts/resources, frontmatter and expansion |
| `tests/functional-parity/` | Manifest-driven process, transcript, session, extension and SDK golden probes |

## Critical Conversation Flow

```text
input
  |-> Core instruction resolver -> bounded trust-aware system prompt
  |-> ! / !! -> trust check -> Core shell runtime -> stream + persist command
  `-> prompt/resource expansion or built-in/extension command
       -> before:agent -> persist user message
       -> Core McpSessionHost refresh -> direct declarations
       -> Core runToolLoop
            -> before:provider -> provider stream
            -> before:tool -> tool -> persisted call/result
            -> consume bounded steering batch before the next model turn
       -> consume steering before follow-up work
       -> persist assistant response -> lifecycle events/rendering
```

An `AbortController` must reach provider and active tool work. Fullscreen and regular input share cancellation semantics; RPC accepts commands concurrently so abort and UI responses can resolve active asynchronous work without corrupting JSONL framing.

Interactive/print startup and the Web server register the same `read`, `bash`, `edit`, `write`, `grep`, `find`, and `ls` tools from Core, plus `powershell` on Windows. Core owns exact selection; the CLI-only adapter resolves [patterns and adjustments](./resources-and-settings.md#cli-tool-selection) before that policy. CLI defaults expose `read,bash,edit,write` plus extension tools; `--tools`, `--exclude-tools`, `--no-builtin-tools`, and `--no-tools` are reapplied after reload. The detached Web runtime retains its scoped preset/allowlist behavior through that same selector. A provider call cannot execute a registered tool omitted from its run declarations.

Reads, searches, and CLI `@path` inputs are canonicalized inside the active workspace. `@path` accepts bounded UTF-8 text and signature-validated PNG/JPEG/GIF/WebP images; traversal, escaping links, hardlinks, binary text and oversized payloads fail before the provider call. Core holds/revalidates the parent and a no-follow regular-file descriptor (parent-fd anchored on Linux), rejecting observable file/directory replacement or in-place changes before returning bytes. Canonical safe in-root aliases remain valid, existing MIME/size/count/aggregate limits are unchanged, and abort at empty-file EOF still closes handles with a fixed error. `bash`, direct `!`/`!!`, `edit`, and `write` additionally require resolved project trust; command output, file reads, directory listings, and search results are bounded. All shared shell paths receive a filtered environment that removes credential-like variable names and terminate process trees with escalation; RPC streams raw output chunks without putting diagnostics on stdout.

### Native Windows Bash selection

`ShellCommandRuntime` (direct CLI and detached commands) and the workspace `bash` executor (including RPC operator shell) use internal `executeBashCommand` after admission. On Windows, an explicit shell wins. Otherwise check both Program Files Git Bash launchers, then query the first `git.exe` on absolute drive PATH entries for `var GIT_SHELL_PATH`, then check PATH for `bash.exe`. Resolve only the expected `usr/bin/sh.exe` layout to its `bin/bash.exe`. No `where` shell, implicit cwd search, automatic CMD/PowerShell fallback or extra discovery for a replaced command. The Git probe uses filtered environment, at most five seconds within the caller deadline and a 4 KiB capture. Its output is never command output.

Windows Bash uses `-c` with a fixed runner that unsets `AI_HARNESS_BASH_COMMAND` before executing the script. Legacy WSL launchers use `-s` with stdin; WindowsApps aliases retain argv. Keep the original argument byte limit before discovery. The separate `powershell` tool and generic `executeShellCommand` (including credential and MCP command resolution) retain their previous defaults. See the [synthetic Windows controls](../../../audit/pi-functional-differences/evidence/2026-12-16-new10-inventory/README.md#approved-windows-bash-selection).

## Persistence, Trust, and Extensions

- A normal invocation creates a new session. `--continue` reopens the newest session for the current workspace; `--resume` shows an interactive selector; `--session <path|id>` opens a file or ID prefix; `--session-id <id>` opens or creates an exact valid ID; and `--fork <path|id>` copies a source into a new session.
- `--name` applies a startup title. An explicit `--session <path>` keeps that file's parent directory; otherwise directory precedence is `--session-dir`, `AI_HARNESS_SESSIONS_DIR`, settings `sessionDir`, then `~/.ai-harness/sessions`. `--no-session` disables persistence.
- Global JavaScript extensions load from `~/.ai-harness/extensions`; settings can add local exact file/directory paths. Enabled package extensions come from the shared Core package catalogue.
- Project extensions under `.ai-harness/extensions`, project package resources, and package themes remain blocked until `ProjectTrustManager` resolves the canonical cwd as trusted.
- Before inspecting project resource bodies, Core inventories bounded path metadata for `.ai-harness` settings/resources/system prompts, project skills/prompts and enabled ancestor context candidates. Interactive `ask` mode prompts only when that inventory is non-empty; print/JSON/RPC `ask` mode refuses it safely, while global `always`/`never` and process flags resolve without a prompt. An implicitly safe empty folder may use operations, but its separate body-loading gate stays closed against resources that appear after inventory.
- Saved trust is a canonical v2 decision map shared with the Web server. The nearest exact/ancestor allow or refusal wins, v1 allow-lists migrate on mutation, reads refresh across processes, unsafe store files fail closed, and writes are lock-serialized, private and atomic.
- Project settings/resources, ancestor context files and project `.ai-harness` system files are blocked until the resolved process trust allows them, including project `sessionDir`; user-owned files under the agent directory remain a separate source boundary. Run `/reload` after changing a saved decision during an interactive session.
- `--extension` and `AI_HARNESS_EXTENSIONS` add explicit loader paths above settings.
- `/reload` re-resolves settings/resources and replaces the managed extension generation atomically; startup-only values require restart.
- Themes `dark`, `light`, and `system` are built in. `system` immediately supplies a contrast-safe fallback, then performs a 100 ms bounded OSC 10/11 and ANSI 0–15 probe, accepts valid late/light-dark notification reports, and live-renders the updated palette. Readline/fullscreen receive a filtered input stream so OSC/CSI reports never become keystrokes. Custom themes support bounded variables, named/hex/ANSI-index colors, rich renderer tokens and optional export colors; project-located themes require trust even when selected explicitly. `/theme [name]` applies a live replacement.
- Core discovers shallow automatic `themes/` roots, ordered global/trusted-project `themes` selectors and eligible package files, then literal repeatable `--theme-source <path>` requests. Later sources win filename collisions; settings support globs, exact `+`/`-` and `!` exclusion. Strict `--no-themes` skips automatic/settings/package admission while retaining built-ins and explicit source/direct-file selection, never bypassing trust. Selection follows CLI → `AI_HARNESS_THEME` → trusted settings → `auto`. Reload refreshes candidates; inventory marks the exact active file and reports a directly loaded palette without giving it discovery authority. See [terminal theme contracts and bounds](./themes.md).
- Theme/keybinding files are user configuration; malformed input must fail or fall back safely without reflecting file bodies.

## Associated Tests

- `packages/cli/src/utils/{keybinding-config,keybinding-manager,keybinding-source,terminal-actions,keypress-gate,hotkey-view,keybinding-schema}.test.ts` — strict owned layers/races, passive metadata, native consumption/pass-through, complete action defaults, full-value redaction before clipping and schema asset parity
- `packages/cli/src/cli/{keybindings-process,keybindings-escape-process,keybindings-scroll-process}.test.ts` — actual emitted regular/fullscreen actions, all-action view/filter/reload/trust/headless purity, draft/caret/history/editor lifetimes, disposable-secret suppression, original split-Escape timing and real persisted history pages
- `packages/cli/src/tui/{terminal-escape,terminal-scroll}.test.ts` — passive split-Enter projection, actual page contents/direction/bounds/arrival anchors, current redaction, controls/width and unchanged live streams; the genuine installed parity leaf adds both packed PATH-bin hosts and schema/reload/modal proof, using disclosed offline dependency seeds

- `packages/cli/src/security/privacy-warnings.test.ts`, `packages/cli/src/cli/export-command.test.ts`, `packages/cli/src/rpc/rpc-controller.test.ts` and the genuine packed installed leaf — fixed bounded notices, warning-before-share/write ordering, synchronous sink failures, four-format stderr hygiene, preserved unknown text/redaction, additive correlated RPC warnings without extra records and installed PATH-bin exports

- `packages/cli/src/cli/startup-credential-arity-process.test.ts`, `extension-args.test.ts` and the installed parity leaf — actual contributed boolean/string arity, exact provider-bound prompt bytes/encoded variants, genuine CLI/env masking, early-error secrecy, RPC framing and four genuine PTY reloads

- `packages/core/src/resources/{resource-home-selectors,resource-template-arguments}.test.ts`, `packages/cli/src/cli/resource-home-process.test.ts` and matching installed consumers — literal home roots, all legacy path layers, modifier order, missing/empty/default arguments, exact body admission, project refusal and conserved legacy string ABI
- `packages/core/src/resources/resource-discovery-policy.test.ts`, `packages/cli/src/cli/resource-discovery-process.test.ts` — independent discovery/all-loading policies, suppressed option fields, exact/zero real body opens, all headless adapters, four genuine PTYs/reloads/fresh invocation and installed Core/SDK/PATH-bin declarations/body admission
- `packages/core/src/providers/offline-policy.test.ts`, `packages/cli/src/cli/offline-mode{,-process}.test.ts` — explicit passive Core policies, flag/environment admission, actual loopback discovery/OAuth/command controls, immutable reload, definitive option arity, six genuine PTYs and conserved explicit network/tools; installed declarations/bin coverage remains in the public parity leaf

- `packages/cli/src/cli/length-stop-process.test.ts`, `json-output.test.ts` and the installed PATH-bin leaf — real loopback-provider partial/empty output limits, normal controls, multi-prompt nonzero status, stderr isolation, unchanged JSONL lifecycles, RPC continuation/history and persisted usage
- `packages/cli/src/cli/headless-signal-process.test.ts`, its portable fixture and the installed consumer — real held HTTP/SSE cancellation in print/JSON/RPC, opposite second signal during async cleanup, transport closure, exact exits/channels, lifecycle settlement and journal readback
- `packages/cli/src/cli/{args,json-output,invocation,shell-controller,package-command}.test.ts` — strict options and package parsing, JSON events, package/resource process integration, modes, process exits/stdout purity, real pseudo-terminal steering/follow-up ordering and direct shell trust/stream/abort/persistence
- `packages/core/src/mcp/tool-exposure-{patterns,runtime}.test.ts`, `packages/cli/src/cli/mcp-pattern-process.test.ts` and the genuine installed parity leaf — exact-first/ordered star matching, real stdio metadata/effects, canonical global/project writes, public Core hosting and print/JSON/RPC declarations; SDK sessions still do not automatically host MCP
- `packages/cli/src/cli/{no-mcp-args,no-mcp-process}.test.ts`, `packages/core/src/extensions/startup-no-mcp-option.test.ts` and the genuine installed parity leaf — strict reserved flag/metadata, native hosted denial over explicit settings, all five execution modes, two real terminal reloads, no-flag peer control and ordinary-prefix tool conservation; test-only PTY dependency resolution never enters the product environment
- `packages/cli/src/cli/tool-selection.test.ts` and the extended `cli/no-mcp-process.test.ts`/installed consumer — literal Core controls, name/star expansion, ordered repeated adjustments, exclusion precedence, no-tools/no-builtins/presets, lazy metadata, unchanged helper activation, definitive contributed arity and actual five-host declarations/two terminal reloads
- `packages/cli/src/cli/{mcp-command,mcp-oauth-command}.test.ts` — strict management/exposure parsing and a real loopback PKCE login, encrypted persistence/logout, invalid storage/timeout, cancellation/expiry and listener closure
- `packages/cli/src/cli/{provider-auth-command,export-command}.test.ts` — actual built/installed PATH-bin HTTPS device/body/poll/cancellation/encrypted publication, unchanged user codes/monotonic timeout, selected no-follow trusted exports, real bytes/modes/redaction and failed publication
- `packages/cli/src/cli/kimi-oauth-process.test.ts`, `packages/cli/src/commands/native-issuer-login.test.ts` — native Kimi print/JSON/RPC refresh/private restart/offline/logout and shared canonical/foreign interactive issuer ownership
- `packages/cli/src/security/oauth-device.test.ts`, `packages/cli/src/utils/session-export.test.ts` — shared caller pre-abort/body cancellation, explicit Kimi forms/required fields/configuration refusals and escaped tool labels without double escaping
- `packages/cli/src/cli/provider-auth-command.test.ts`, `packages/core/src/providers/credentials.test.ts` — issuer/label independence, actual HTTPS login, encrypted reopen and separate built-Core SDK refresh before Bearer dispatch, generic fallback and bounded registration/refusal. The quota fixture is HTTP 400, not successful CAS/race proof; installed Kimi provider/declaration coverage is separate from issuer-login acceptance.
- `packages/core/src/tools/codemode.test.ts` — sandbox budgets, isolation, live nested authorization and transactional branch store
- `packages/core/src/plugins/plugin-service.test.ts` — npm/Git/local source policy, filters, fresh source trust through locks/Git, scopes, symlink rejection, atomic state and concurrent mutation
- `packages/core/src/plugins/{package-command,npm-source-override,npm-argv-admission}.test.ts` — real shell-free literal processes, bounded own-slot admission, immutable exact-source explicit choices, revocation and denied-operation cleanup
- `packages/core/src/providers/{model-catalog,credentials,provider-network,provider-websocket.integration}.test.ts` and `packages/cli/src/cli/model-list.test.ts` — shared assembly/discovery, credential/network bounds, real local WebSocket/proxy behavior, full-ID-first resolution, scopes, fuzzy listing and protocol metadata
- `packages/cli/src/providers/configured-providers.test.ts` and `provider-runtime.test.ts` — common environment, startup scopes, non-persistent key overrides, native Mistral credential precedence/encrypted reopen and offline command refusal
- `packages/cli/src/cli/mistral-conversations-process.test.ts` — preserved bare/custom extension registrations plus extension-free native print/JSON/RPC prompts, settings/scopes, passive startup and durable API/accounting; the installed Mistral scenario separately exercises all three native modes
- `packages/cli/src/sessions/startup-session.test.ts` — startup selectors, exact IDs, naming, forking, cwd filtering and directory precedence
- `packages/cli/src/commands/handler.test.ts` — built-in commands, sessions, providers and import/export
- `packages/cli/src/rpc/{rpc-server,rpc-controller,rpc-extension-ui}.test.ts` — legacy migration requests, command envelopes/events/queues/state, compaction and extension dialogs
- `packages/cli/src/rpc/rpc-extension-ui-{state,process,public}.test.ts` — bounded replay/presentation/delivery, schema updates, malformed replies, real redacted signal ownership, actual emitted RPC executable response/abort/session-change/EOF and genuine exported declarations
- `packages/core/src/config/agent-settings.test.ts` and `packages/core/src/security/project-trust.test.ts` — safe schema loading, migration, trusted merge/global-only policy, provenance, resource-sensitive exact/inherited/refused trust, cross-process refresh and path resolution
- `packages/core/src/prompts/{prompt-input,prompt-input-stability,instruction-context}.test.ts` and `packages/core/src/tools/{tool-selection,shell-command-runtime,workspace-tools}.test.ts` — shared file/instruction ingestion, trust/precedence/bounds, tool policy and CLI/Web shell lifecycle
- `packages/cli/src/resources/resource-manager.test.ts` and `packages/cli/src/security/project-trust.test.ts` — AiHarness roots, CLI trust adapter, ordered resource selectors, precedence and bounded Markdown loading
- `packages/cli/src/agent/{tool-loop,provider-turn}.test.ts` — CLI re-exports and bounded pre-delta retry
- `packages/cli/src/extensions/extension-loader.test.ts` — explicit extension paths and reload
- `packages/core/src/themes/theme-sources.test.ts`, `packages/cli/src/cli/theme-sources{,-process}.test.ts` — passive bounded selection, readonly public input, automatic/settings/package/explicit precedence, trust, real PTY reload and headless conservation
- `packages/cli/src/tui/mode.test.ts` — flag/environment/capability precedence
- `packages/core/src/agent/{message-queue,runtime}.test.ts` — common queue modes/bounds plus detached Web scheduling
- `packages/cli/src/tui/{terminal-ui,fullscreen-ui,fullscreen-input,theme-manager,theme-input-filter}.test.ts` — rendering, concurrent input, queue shortcuts/editor restoration, adaptive themes and OSC/CSI-to-keypress filtering
- `tests/functional-parity/functional-parity.test.ts` — positive/negative CLI and automation goldens, stdout purity, session migration, extension API versioning and built-package SDK probes
- `tests/functional-parity/installed-executable.test.ts` — genuine local pack/install outside checkout, PATH bin, read-only/no-network proof, installed public declarations/extensions/QuickJS assets and unchanged protocol goldens

## Common Changes

### Add a slash command

Register and test it in `commands/handler.ts`, verify dispatch/completion in `index.ts`, update regular and fullscreen help, then update both language versions of the user guide.

### Change terminal input or rendering

Update both interactive paths where behavior is shared. Test narrow dimensions, ANSI/Unicode width, history/completion, cancellation, external editor transitions, and terminal restoration. For keyboard changes, keep callbacks in the host, update `utils/terminal-actions.ts` and the packaged schema together, preserve reserved native ownership and test real PTY consumption, passive browsing, full-value redaction, reload and packed PATH consumers.

### Change RPC

Keep stdout strictly JSONL, validate untrusted IDs/params, update RPC tests, affected functional-parity transcripts and automation documentation, and preserve cancellation/persistence semantics. A deliberate golden change follows the bilingual public contract policy and requires migration/version handling when breaking.

## Related Domains

- [`terminal-contract.md`](./terminal-contract.md) — native capability/action/settings matrix, Unicode/multiline/paste/undo and actual PTY bounds
- [`editor-schemas.md`](./editor-schemas.md) — public owned settings/model editor projections, installed assets and native-authority limits
- [`codemode.md`](../extensions/codemode.md) — shared sandbox, ceilings and branch store
- [`themes.md`](./themes.md) — bounded theme discovery, adaptive system palette and complete shipped schema
- [`providers.md`](../providers/providers.md) — provider initialization and streaming
- [`sessions.md`](../sessions/sessions.md) — JSONL persistence, branches and compaction
- [`extensions.md`](../extensions/extensions.md) — commands, hooks, tools and trusted loading
- [`security.md`](../security/security.md) — project trust and credential handling

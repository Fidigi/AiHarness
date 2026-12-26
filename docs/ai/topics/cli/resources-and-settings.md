# Resources And Settings

> **Navigation:** Read [project-map.md](../../project-map.md) first, then the [cli-reference overview](./cli-reference.md) for shared entry points and contracts.

## Overview

Owns CLI settings, active tools, MCP and package administration, code mode and instruction composition. Historical evidence does not replace current-checkout validation.

## Agent Settings

The CLI and RPC first call `resolvePreTrustAgentDirectory()`. `AI_HARNESS_AGENT_DIR` is used only when its canonical symlink-free location is outside the workspace; otherwise Core chooses an independent home/XDG/UID-temporary fallback or fails closed. This prevents project-controlled settings or `trust.json` from authorizing themselves. The resulting `<agent-dir>/settings.json` is merged with trusted `<cwd>/.ai-harness/settings.json`. Project settings are not opened before project trust; project `sessionDir` joins storage precedence only after trust resolves. Settings files must be hardlink-free, nonsymlink regular UTF-8 JSON objects no larger than 256 KiB by default. Unknown or invalid fields are ignored independently with bounded path-and-field diagnostics that do not print values. Legacy `queueMode`, `websockets`, skill-object, and `retry.maxDelayMs` forms migrate in memory; AiHarness does not rewrite either file.

Objects merge recursively, project scalar/array values override user values, and resource arrays are combined. A project `defaultTools` list containing only `+name`/`-name` entries modifies the user list; a list containing plain names replaces it. `cacheWarming`, `defaultProjectTrust`, `httpProxy`, and `deviceId` are agent-directory-only. `/settings` displays selected effective values and their `global`/`project` provenance without exposing proxy values or credentials.

Implemented runtime settings include model-owned data-image `images.autoResize` for new prompt/post-hook tool appends (see [image preparation](../providers/image-preparation.md#physical-image-append-composition-04b-partial)); virtual prompts use the [last successful physical response/default](../providers/image-preparation.md#routed-image-policy-04b-partial), not speculative routing; native prompt image inputs are data-backed, not URL fetch requests, and trusted [images.blockImages](../providers/image-preparation.md#conversation-image-blocking) now replaces outgoing user/tool images with disabled-text placeholders without rewriting saved data. The 04b closure also binds prepared JSON/RPC user-event bytes to saved/wire data. Other implemented runtime settings are startup provider/model, `enabledModels`, default/per-model thinking, default tools, session directory, compaction enable/reserve/keep values and exact model overrides, agent and provider retry timing, provider transport/proxy/deadlines, trusted API-key commands, interactive/RPC steering and follow-up queues plus their delivery modes for detached trusted Web runs, `defaultProjectTrust`, theme and TUI mode, all three `quietStartup` modes plus process-only `--verbose`, explicit navigation `branchSummary.reserveTokens`/`skipPrompt`, external editor, shell path/prefix, literal package `npmCommand`, local extensions, skills/prompts and `enableSkillCommands`. Explicit CLI options remain strongest. Session storage resolves an explicit session path, `--session-dir`, `AI_HARNESS_SESSIONS_DIR`, settings `sessionDir`, then the AiHarness default.

Compaction `modelOverrides["provider/model"]` are re-resolved after interactive `/model` (including cycling), `/provider` and `/reload`, RPC `set_model`/`cycle_model`, and RPC `switch_session`. Models without an override restore inherited/default reserve and keep thresholds; a session's automatic-compaction opt-out is unchanged. RPC has no live file watcher: explicit `reload_context_settings` refreshes only compaction/branch-summary files. CLI/RPC gate automatic compaction on the effective context estimate strictly exceeding the selected published window minus reserve; non-mock models without published limits use a 128,000-token policy fallback. Keep thresholds select retained entries, not the window trigger. System/tool wire overhead and exact vendor tokenization/overflow recovery remain separate; unknown-limit presentation stays unknown.

Interactive `/reload` re-reads saved trust and settings, credentials, network policy, provider/model/thinking selection, package inventory, instructions, resource selectors, extensions, skill commands, default-tool additions, steering/follow-up delivery modes, shell callbacks, package command selection and the active theme. Session-only and command-line trust decisions remain process-local across reload. Session directory, terminal renderer kind, RPC queue defaults and existing persisted-session location remain startup values. Cache warming, detailed terminal rendering/Markdown options, updates, telemetry and configured billing warnings are not applied by the CLI; the [per-setting terminal map](./terminal-contract.md#per-setting-native-support-map) lists every stored-only field. Interactive startup/reload warns value-free, and `/settings` labels unsupported fields and distinguishes saved theme/mode from active host state. Fixed privacy notices are independent. Navigation summaries remain explicit rather than a startup/reload side effect.

Configured skill and prompt paths resolve relative to the declaring agent directory or project `.ai-harness` directory. A leading `~`/`~/` after an optional `+`, `-` or `!` resolves from home, including legacy Core string paths and explicit CLI selectors; home stays literal even with brackets. Neither usernames nor interior tildes expand. Ordered plain/`+` includes and exact/glob `-`/`!` exclusions are applied around automatic user/project roots. For negative CLI values use `--prompt-template=-~/path` or `--skill=-~/path` to retain strict option parsing. Expansion never grants project trust. Discovery is trust-gated, symlink-free, bounded to 10,000 files, and each Markdown source is a race-checked, hardlink-free UTF-8 regular file capped at 1 MiB. Core records metadata-only scope/source/origin/selector/trust provenance. CLI, RPC and Server skill catalogues require frontmatter with non-empty `name` and `description`; the normalized name must exactly match its directory, and `disable-model-invocation`, when present, must be `true` or `false`. Local extension includes and ordered exclusions are honored; JavaScript/TypeScript entries are revalidated as bounded nonlinked regular files before import. Core evaluates typed entry bytes through a private transpile-only graph with the host's public Core namespace, excluding declarations; no implicit tsconfig aliases or sandbox are added. Missing literal module requests have [bounded main/suffix resolution](../extensions/loading-and-reload.md#literal-module-requests), without turning automatic extension directories into adjacent files. Native JavaScript has [owned Core root aliases](../extensions/loading-and-reload.md#native-javascript-host-identity) without replacing dependency caches or foreign require adapters. See [typed extensions](../extensions/loading-and-reload.md#typescript-entry-evaluation) and [directory manifests](../extensions/loading-and-reload.md#directory-manifests) for stable, bounded, exact directory-relative entry selection before imports. Enabled package extensions, skills, prompts and themes join the same interactive/print/JSON/RPC startup and reload paths; a selected package theme can be addressed by its JSON filename stem. Core's bounded discovered-file selector also handles ordered settings include globs and exact add/remove operations before imports; declaring directories remain literal. The separate [optional built-in policy](../extensions/loading-and-reload.md#optional-built-in-capabilities) resolves `builtin:mcp`, `builtin:codemode` and `builtin:tool-search`: global exact removal wins over addition, then the last trusted-project modifier wins, then explicit `-e builtin:name`. `--no-extensions` (`-ne`) disables automatic/settings/environment/package executable discovery and these capabilities, not explicit `-e` code, ordinary tools/resources or explicit administration. Place discovery flags before contributed options. Interactive `/reload` refreshes policy and retires disabled MCP connections; RPC requires restart. Codemode activation and tool authorization remain separate; Server/Web composition is unchanged.

Template command parsing preserves explicit `""`/`''` positions without invoking a shell. AiHarness `${1:-fallback}` defaults only a missing position, not an explicit empty value; `${@:-fallback}` uses the joined argument string. Slices and replacements preserve existing semantics and are not recursively expanded. RPC/interactive slash input expands templates; print/JSON positional slash text remains literal. The public SDK resource loader takes already parsed string arrays.

### File glob limits

Core `security/file-glob.ts` compiles each file pattern once per operation with `minimatch` 11.0.9 and Node-compatible path options. This covers `find`, the file filter of `grep` (not its search expression), Markdown, extension and theme selectors, built-in exclusions and `selectAgentResourcePaths`. It does not change model scopes, package filters, tool-name patterns, literal bases or exact `+`/`-` operations. For example, `item{1..100001}.ts` matches both endpoints without enumerating the integers.

[IMPORTANT] A truncated exclusion could activate a resource. Reject excessive eager expansion before matching: at most 100,000 alternatives and a conservative four-million-character estimate, 1,000 groups and 100 levels of nesting. Simple safe integer ranges of at least 100 values can use a compact matcher; explicit steps and ambiguous contexts such as character classes are budgeted as materialized ranges. Over-budget queries fail before workspace traversal. Do not convert a selector compilation error to `false`: reject the candidate instead of partially replacing a valid selection. Test via `core/src/{extensions/extension-selectors,resources/resource-selector-boundaries,tools/workspace-tools}.test.ts` and `cli/src/cli/extension-selectors-process.test.ts` under `packages/`.

### Markdown discovery suppression

`--no-skills` / `-ns` and `--no-prompt-templates` / `-np` map to Core's additive `discoverSkills: false` / `discoverPrompts: false`, not legacy all-loading denials. Automatic roots, settings selectors and package candidates are omitted for that kind, while repeatable explicit `--skill` / `--prompt-template` paths retain normal exact/glob ordering, deduplication and trust. `/reload` retains CLI policy, refreshes explicit bytes and ignores newly configured automatic candidates; RPC retains its startup snapshot. This does not suppress settings/trust diagnostics, instruction loading, tools, extensions or theme policy.

Core defaults remain true; `disableSkills` / `disablePrompts` still deny every load including explicit paths. A suppressed Core layer is not inspected at manager construction; this is not a promise about arbitrary caller getters or SDK factory spreads. Print/JSON positional slash text remains literal, with exact body admission tested independently; RPC and both terminal modes exercise actual resource expansion.

## CLI Tool Selection

`--tools 'read,mcp__docs__*'` replaces defaults; only `*` is special (zero or more characters), matching is case-insensitive and other punctuation is literal. Unmatched patterns select nothing; unknown literal names remain errors, except the existing hosted-MCP/helper placeholders. A list containing only exact `+name`/`-name` entries instead adjusts the configured defaults plus independently eligible extension/hosted tools. For example, `--tools '+grep,-bash'` retains other defaults. Modifiers apply in order without deduplication; mixed plain/modifier lists, empty signed names and wildcard modifiers are rejected. Negative-leading values work as `--tools=-bash,+grep` or a separate quoted argument. When contributed option arity is unresolved, bootstrap guesses cannot reject apparent tool syntax that the definitive parse identifies as prompt text.

`--exclude-tools '*write*,bash'` resolves names/patterns and always wins after replacement/adjustment. `--no-tools` and `--no-builtin-tools` define the adjustment base; exact additions can opt selected tools back in, but presets, current ownership, exposure and hosted-capability denial remain authoritative. Optional code mode is not activated merely by adjusting an ordinary default. The private CLI adapter re-expands against current static/direct/searchable metadata, including after lazy discovery and terminal reload; Core/Server `allowedTools` and `excludedTools` stay exact, with no new public selector field or MCP-name-prefix denial. No saved active-tool intent, branch restoration or D08 acceptance is added.

## MCP Administration and Runtime

MCP configuration is shared with the Web server: global entries live in `<agent-dir>/mcp.json`, project entries in `<cwd>/.ai-harness/mcp.json`, and project reads or writes require a saved exact/inherited allow. Process-only `--approve` does not unlock MCP project bodies. Top-level administration exits before providers, sessions, extensions or the TUI:

```bash
ai-harness mcp list --global
ai-harness mcp list --project --json
ai-harness mcp add docs --url https://docs.example.test/mcp
ai-harness mcp add local -- node ./server.mjs
ai-harness mcp test local
ai-harness mcp disable local
ai-harness mcp exposure docs deferred
ai-harness mcp exposure docs hidden --tool lookup
ai-harness mcp login docs --no-open --timeout 120
ai-harness mcp logout docs
ai-harness mcp remove local
```

`list` is file-only and value-free. `test` rereads one exact target and uses Core's bounded short-lived diagnostic. Add/mutation commands use the same schema, revision, trust, lock and atomic writer as Settings; the adapter never serializes removed entry data. `ai-harness mcp --help` is authoritative. Top-level `mcp login <name>` uses Core's detached loopback/paste flow, requires encrypted durable storage before network access, and opens a browser unless `--no-open`. Authorization/callback addresses go to stderr; paste is available on a TTY. `--timeout` is an integer 1–300 seconds (default 300); SIGINT/SIGTERM cancels and closes the listener (exit 130), expiry/failure exits 1 and success 0. `mcp logout <name>` removes local credentials without issuer revocation. `--scope global|project` and `--json` use the common management adapter. Interactive slash/RPC sign-in commands are not provided. When `AI_HARNESS_MASTER_KEY` and the same independently trusted agent/data directory are configured, CLI and RPC persistent hosts reuse Core's encrypted MCP OAuth state and passive provider factory: ordinary prompts may use/refresh stored credentials but never publish an authorization URL. One-shot `mcp test` remains OAuth-free.

Interactive `/mcp` reports the current process-local persistent states; `/mcp tools` prepares and lists direct tools, and `/mcp reconnect` closes the session's records before a fresh preparation. Interactive, print/JSON and modern RPC prompts all use Core's `McpSessionHost`. It rereads config/trust before every prompt, reuses unchanged exact connections, awaits only `direct` servers, and exposes provider-safe names such as `mcp__docs__lookup`; normalized collisions receive stable hash suffixes. Session `chat-only` exposes none, while `read-only` accepts only server-declared `readOnlyHint` tools. Disabled, hidden, codemode and deferred tools are not direct declarations. Exposure accepts `direct|codemode|deferred|hidden`; `--tool <remote-name-or-pattern>` atomically writes a `toolExposure` override instead of the server default (quote patterns, for example `--tool 'read_*'`). Resolve the original remote name exact-first, then the first matching pattern in property order, then the server default (`direct` if omitted). Only `*` matches zero or more characters; matching is case-sensitive and all other characters are literal. Provider-safe namespaces are not pattern authority. Hidden tools are excluded from discovery and nested execution; wholly hidden servers do not connect for prompts unless a non-hidden override makes them eligible.

When an allowed codemode/deferred MCP or extension tool exists, Core declares the synthetic model-only `tool_search` tool without declaring candidate schemas. It ranks bounded name, description, schema and namespace text with BM25 (eight matches by default), waits for indirect MCP metadata only after a search, and makes successful deferred matches available on the next provider call—not later calls in the same response. The activation list is persisted on the search result and follows the active branch through resume and fork. Every restoration reapplies the current preset, `--tools`, `--exclude-tools`, `--no-tools`, `--no-builtin-tools`, extension policy and MCP `readOnlyHint`; forged/stale names cannot bypass declarations. `codemode` exposure is searchable but remains script-only, even after activation; it never manufactures sandbox permission. Static, discovered and direct MCP calls all pass through the same Core hooks/events and persistence loop, with bounded/redacted results and cancellation. Connections close after the post-prompt idle window or process shutdown.

A complete MCP entry can pin a dialect in `mcp.json` or an explicit JSON import; see [MCP protocol selection](../server/resource-administration.md#mcp-protocol-selection). Legacy and stateless runtimes use the same CLI trust and OAuth ownership.

### Hosted MCP denial

Strict, reserved and idempotent `--no-mcp` disables the CLI's hosted MCP capability in regular/fullscreen, print, JSON and RPC. It is valueless: `--no-mcp=<value>` fails before executable admission. The process denial wins after configured built-in policy and explicit `-e builtin:mcp`, and remains pinned across interactive settings/extension reloads. It does not rewrite settings or disable explicit standalone MCP administration.

The loader denies the native hosted capability, not names beginning with `mcp__`. Ordinary extension tools with that prefix, workspace tools, `codemode` and `tool_search` retain their independent selection/policy. Public Core/Server `allowedTools` remains an exact allowlist; this flag does not add tool patterns, alter branch activation, grant trust or sandbox privileged extension code. Embedded RPC startup can supply `noMcp: true`; there is no new persisted field or global Server/Web switch.

## QuickJS Code Mode

Core's [bounded code-mode contract](../extensions/codemode.md) is shared by CLI/JSON/RPC and Web. The helper is inactive by default: explicitly include `codemode` and permitted nested tools in `--tools` or `defaultTools`. Trusted `codemode.mode` selects `on`/`only`, and `codemode.inlineBudget` accepts 0–3000 estimated tokens. Existing replacement allowlists, exclusions, no-tools/no-builtins, extension ownership and presets still apply. Automatic activation is possible with configured code-mode settings and eligible indirect tools.

User source is an async body evaluated only inside QuickJS in a disposable resource-limited worker. It exposes eligible `tools`, `ALL_TOOLS`, bounded metadata/namespace helpers, async parallel calls, text/console/return/exit and branch-local JSON store/load. Nested tools return redacted text and pass through the common hooks; hidden/model-only controls, recursive code mode and `spawn_subagent` are unavailable. Every call, including queued calls, reapplies eligibility and MCP read-only policy. Guest scripts have no Node/files/network/timers; eligible classifier/image helpers use the host-owned current-provider bridge with bounded requests and fresh availability checks, not script-supplied credentials. Deadline, fuel, VM/stack, source/input/output, aggregate results, call/concurrency and store ceilings are documented in the Core topic. Failure/cancellation terminates the worker, aborts outstanding tools and discards new store values; already performed host effects are not rolled back.

## Package Administration

Package commands exit before provider, session, executable-extension or TUI startup. Use `ai-harness package --help` for the complete action help. `install`, `remove`/`uninstall`, `update`, `list`, and `config` are direct aliases; every action also has the explicit `package` form:

```bash
ai-harness package install npm:@scope/review-kit@^2.0.0 --global
ai-harness package install ./workspace-kit --project --approve
ai-harness package list --json
ai-harness package configure @scope/review-kit \
  --extensions='extensions/*.mjs,!extensions/unsafe.mjs' \
  --skills='+skills/review' --prompts='prompts/**' --themes=
ai-harness package check @scope/review-kit
ai-harness package update @scope/review-kit
ai-harness package disable @scope/review-kit
ai-harness package reload
ai-harness package remove @scope/review-kit
```

Sources are explicit `npm:<package>[@version]`, `git:<https-url>[#ref]`, or absolute/`./`/`../` local paths. Registry and Git installs are staged under the agent directory with selected-manager lifecycle policy and shallow Git checkout; local sources remain in place. Scripts can execute with host privileges, including during automatic configured/temporary resolution; external effects are not rolled back. `list` and `reload` never contact a remote source, while `check`, `install`, and `update` may. `--json` emits the sanitized catalogue or update result. A selector may be the stable key, normalized source, package name, or resolved local path; ambiguous names require `--scope global|project`.

`package update` without a selector commits independently per remote installed package and continues package-specific failures. Exact npm pins are skipped (including `v`-prefixed versions), but an explicit selected update can reinstall the same pin; Git always retains its configured ref. Configuration-managed and untrusted targets are reported as skipped. JSON adds operation-only `updateBatch` to the ordinary catalogue; text prints each outcome. Partial failure exits 1 after preserving successful updates. During batch execution SIGINT/SIGTERM abort the active runner, stop later work and emit the available report before exits 130/143; committed packages remain committed. Invalid shared executable/source policy still rejects before batch work, and source trust is refreshed per target. These are not global rollback or external-script-effect guarantees.

`package configure` can narrow each manifest-declared resource kind with comma-separated package-relative paths or globs. `+path` is an exact include, `-path` an exact exclusion, and `!glob` a glob exclusion; an empty option such as `--themes=` disables that kind. `--reset` restores manifest defaults. Filters never add a resource the package did not declare.

The shared Core service persists non-secret state in `<agent-dir>/plugins.json`, serializes inter-process mutation with a heartbeat lock, performs owner-only atomic writes, validates paths and bounded manifests without following resource symlinks, and rolls back failed managed-package replacements. Project installation, configuration, enabling, updating, and resource loading require resolved project trust; disabling and removal remain available as safe cleanup, and `--approve` is only a one-process decision. The Server/Web API uses the same service through a thin adapter, so package state, source policy, inventory and updates are not maintained twice.

`npmCommand` is a copied executable-plus-literal-prefix array (1–64 items, 4,096 UTF-8 bytes/item, 32 KiB total). Core `plugins/package-command.ts` bounds own primitive slots before iteration/allocation, never invoking numeric getters or custom iterators. Relative executable paths resolve from the declaring settings directory; malformed winning/higher layers block without PATH/global fallback, while a clean eligible project command replaces lower invalid policy.

Manager selection follows pinned Pi's direct executable, last-`--` wrapper and unique-prefix candidate rules; ambiguous wrappers reject before Git/npm work. npm disables automatic peers with `--legacy-peer-deps`, pnpm disables auto/strict peers and strict dependency-build refusal, and Bun omits peers. Recognized Git dependency installs remain production-only; opaque Git wrappers receive only `install`. No forced `ignore-scripts` environment or argument overrides the manager's own script rules/allow-lists. Bun metadata checks use `pm view` from the validated managed installation project because its utility requires a manifest; no workspace manifest is fabricated. Argument adaptation is not certification of every manager version or dependency layout.

Project-selected executable or prefix retains exact canonical source authority at every npm/Git boundary, including after locks. Explicit CLI flag/session approval supplies a captured host-only `PluginNpmSourceTrustOverride`; false wins over saved allow, true over saved refusal, without persistence. No override means fresh saved trust, not cached/default trust or target scope. Server captures operation-local eligible settings and never accepts HTTP approval. See [EN policy](../../../users/en/npm-command.md) / [FR policy](../../../users/fr/npm-command.md); no sandbox, executable-byte pin or OS-atomic trust/spawn is claimed.

## Instructions and System Prompts

Every interactive, print, JSON and RPC provider turn receives the same composed prompt from Core. The agent directory is `AI_HARNESS_AGENT_DIR` when set, otherwise `~/.ai-harness`. Context discovery chooses at most one file per directory in this order: `AGENTS.override.md`, `AGENTS.md`, `AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD`. The user-level agent-directory file loads independently; after resolved project trust, ancestor files are appended from filesystem root to the startup cwd. `--no-context-files` (or `-nc`) disables both context sources, but does not disable system-prompt files.

Base prompt precedence is `--system-prompt <text|path>`, then trusted `<cwd>/.ai-harness/SYSTEM.md`, then `<agent-dir>/SYSTEM.md`, then Core's default coding prompt. Repeatable `--append-system-prompt <text|path>` values are appended in command-line order and replace automatic append-file discovery; without the flag, trusted `<cwd>/.ai-harness/APPEND_SYSTEM.md` takes precedence over `<agent-dir>/APPEND_SYSTEM.md`. For CLI values, an existing path is read and a nonexistent value is literal text. The server treats request/configuration prompt values as literal text and uses the same file discovery for trusted Web runs.

Instruction files must be nonsymlink regular UTF-8 files. Reads are capped at 256 KiB per source, 64 context files and 2 MiB total; binary, invalid, oversized or race-changed discovered files are diagnosed and skipped, while unsafe explicit path inputs fail startup. Contents resolved from disk are passed ephemerally to providers rather than copied into session settings. Interactive `/reload` recomputes the hierarchy and current trust state.

```bash
ai-harness --system-prompt ./SYSTEM.md \
  --append-system-prompt "Prefer small changes." \
  --append-system-prompt ./review-rules.md
ai-harness --print --no-context-files --system-prompt "Answer concisely." "Explain this diff"
```


## Common Changes

- Change a contract here only after inspecting its named implementation and colocated tests; use the [overview](./cli-reference.md) for shared entry points.
- For a cross-host change, follow the package boundaries in [project-map.md](../../project-map.md) and retain distinct CLI, HTTP and browser evidence.

## Associated Tests

Use the test paths named in the sections above and the [shared evidence inventory](./cli-reference.md#associated-tests). Historical counts do not replace running the relevant current tests.

## Related Domains

- [Domain overview](./cli-reference.md) — shared contracts and entry points.
- [Run lifecycle](../sessions/run-lifecycle.md) — related domain contracts and cross-package ownership.

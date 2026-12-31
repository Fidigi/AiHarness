# AiHarness User Guide

AiHarness provides two interfaces on top of the same providers and session storage:

- **CLI**: interactive agent in a terminal, with sessions, branches, tools, skills, and extensions;
- **Web**: responsive React workspace with navigation and explorer on the left, chat in the center and a file reader on the right, connected to a detached server agent with sequenced SSE recovery.

This guide covers installation from sources, provider configuration, and daily use of both interfaces.

## Table of Contents

- [Installation](#installation)
- [Quick Start](#quick-start)
- [Provider Configuration](#provider-configuration)
- [Using the CLI](#using-the-cli)
- [Using the Web Interface](#using-the-web-interface)
- [Sessions and Files](#sessions-and-files)
- [Security](#security)
- [Troubleshooting](#troubleshooting)

## Installation

### Prerequisites

- Node.js 22.22.2+, 24.15.0+ or 26+;
- npm 12.1.0+;
- an API key or a local OpenAI-compatible server to use a real model.

The **mock** provider is available without configuration to explore the application.

### Installation from Sources

```bash
git clone https://github.com/Fidigi/AiHarness.git
cd AiHarness
npm install
npm run link:global
```

### Install the `ai-harness` and `ai-harness-web` Commands

The `npm run link:global` command builds the project and installs two executables linked to this repository:

- `ai-harness` for the terminal;
- `ai-harness-web` for the full Web application.

You can then launch them from any folder. Verify that npm's global folder is in your PATH if a command remains unfound.

Global links point to this repository. After modifying code, rerun `npm run build`; there is no need to recreate the links.

## Quick Start

### Terminal

```bash
ai-harness
```

### Web

```bash
ai-harness-web
```

The browser opens automatically at [http://127.0.0.1:3080](http://127.0.0.1:3080). Use `Ctrl+C` to stop the server.

## Provider Configuration

Variables must be set **before** starting the CLI or Web server.

| Provider | Main Variables | Optional Variables |
|---|---|---|
| OpenAI | `OPENAI_API_KEY` | `OPENAI_MODEL` in RPC mode |
| Anthropic | `ANTHROPIC_API_KEY` | `ANTHROPIC_MODEL` in RPC mode |
| Google Gemini | `GEMINI_API_KEY` or `GOOGLE_API_KEY` | `GEMINI_MODEL` |
| Mistral (CLI, `mistral-conversations`) | `MISTRAL_API_KEY` | `MISTRAL_MODEL`, `MISTRAL_BASE_URL` |
| Azure OpenAI | `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_ENDPOINT` | `AZURE_OPENAI_DEPLOYMENT`, `AZURE_OPENAI_API_VERSION` |
| Google Vertex AI | `GOOGLE_VERTEX_ACCESS_TOKEN`, `GOOGLE_CLOUD_PROJECT` | `GOOGLE_CLOUD_LOCATION`, `VERTEX_MODEL` |
| AWS Bedrock | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | `AWS_SESSION_TOKEN`, `AWS_REGION`, `BEDROCK_MODEL` |
| Local / Ollama / llama.cpp / AirNES | `LOCAL_BASE_URL` or `LLAMA_BASE_URL` | `LOCAL_API_KEY`/`LLAMA_API_KEY`, `LOCAL_MODEL`/`LLAMA_MODEL` |

Mistral CLI needs no extension: `ai-harness --offline --model mistral-conversations/magistral-medium-latest:high --print "Review this patch"`. Its default model is `mistral-small-latest`. `AI_HARNESS_MISTRAL_CONVERSATIONS_API_KEY` and `MISTRAL_CONVERSATIONS_API_KEY` override `MISTRAL_API_KEY`. Use `mistral-conversations` for `defaultProvider`, trusted `providerApiKeyCommands` and encrypted credential storage; existing credentials under bare `mistral` are not migrated. Bare `mistral` remains an extension identifier. This does not activate a Web built-in provider or subscription login.

OpenAI example:

```bash
export OPENAI_API_KEY='sk-...'
```

Ollama example:

```bash
export LOCAL_BASE_URL='http://127.0.0.1:11434/v1'
export LOCAL_MODEL='qwen2.5-coder'
```

AirNES example:

```bash
export LLAMA_BASE_URL='http://127.0.0.1:8888'
export LLAMA_API_KEY='llama-cpp'
export LLAMA_MODEL='Qwen3.6-35B-A3B-UD-IQ4_XS'
```

AiHarness automatically appends `/v1` to the local URL on the server side when needed.

## Using the CLI

### Standalone Authentication and Export

`ai-harness auth list --json`, `auth login <provider>` and `auth logout <provider>` exit without starting an agent. Login/logout require the independent encrypted store; login uses operator-configured HTTPS device flow by default, or an explicit native `--issuer` with its supported device/browser/copy-code method. `ai-harness export --session <path-or-id> --format html --output ./conversation.html --approve` exports one existing selected session into the trusted current workspace, without creating a conversation. JSONL output is message-only, not a complete journal backup. See the [standalone command guide](./standalone-operations.md) for grammar, deadlines/cancellation, private channels, formats, source/output boundaries and failure rules.

### Starting Up

After global installation as described above, the normal command is:

```bash
ai-harness
```

To work directly from sources without a global link:

```bash
npm run dev:cli
```

After `npm run build`, you can also call the compiled file directly:

```bash
node packages/cli/dist/index.js
```

Without a saved default or explicit selection, the startup provider is **mock**. Select a configured provider before a real conversation:

```text
/provider
/provider openai
/model
/model gpt-4o
```

Then type a message and press Enter. The response displays progressively.

### Launch Options

| Option | Effect |
|---|---|
| `-h`, `--help` / `-v`, `--version` | prints command metadata without starting a session |
| `-p`, `--print` | runs supplied prompts once and writes only the final answer to stdout |
| `--mode json` | runs supplied prompts once and writes session/lifecycle events as JSONL |
| `--mode rpc` or `--rpc` | enables the JSONL RPC protocol on stdin/stdout |
| `-a`, `--approve` / `-na`, `--no-approve` | allows or refuses the project for this process only without changing the trust store |
| `--tui-mode fullscreen` / `regular` | selects the terminal mode |
| `--fullscreen` / `--regular` / `--no-fullscreen` | legacy terminal-mode aliases |
| `--provider <name>` | constrains `--model` or `--models` to a provider |
| `--model <[provider/]model[:thinking]>` | selects an exact/fuzzy model and optional thinking level |
| `--models <patterns>` | sets an ordered startup and interactive/RPC cycling scope with exact/fuzzy references or globs |
| `--list-models [search]` | prints configured-provider model metadata, optionally fuzzy-filtered, then exits |
| `--api-key <key>` | applies a non-persistent credential override; requires `--model` or `--models` |
| `--thinking <level>` | selects `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, or `max` |
| `--system-prompt <text-or-path>` | replaces the default system prompt with literal text or an existing file |
| `--append-system-prompt <text-or-path>` | appends literal text or an existing file; repeatable and order-preserving |
| `-nc`, `--no-context-files` | disables automatic `AGENTS.md` / `CLAUDE.md` discovery |
| `-c`, `--continue` | continues the newest session for the current workspace |
| `-r`, `--resume` | opens an interactive stored-session selector |
| `--session <path-or-id>` | opens an exact file, ID, or ID prefix |
| `--session-id <id>` | opens or creates an exact validated ID |
| `--fork <path-or-id>` | forks a stored session before startup |
| `--session-dir <directory>` | overrides the session storage/lookup directory |
| `-n`, `--name <name>` | names or renames the startup session |
| `--no-session` | keeps conversation in memory only |
| `--theme dark` / `--theme light` / `--theme system` | selects a built-in theme; `system` probes the terminal palette safely |
| `--theme <file.json>` | loads a custom theme |
| `--theme-source <path>` | adds a literal theme file or shallow directory; repeatable |
| `--no-themes` | skips automatic roots, theme arrays and packages; selection and explicit sources remain |
| `--extension <file-or-folder>` | loads an explicit JavaScript/TypeScript extension; repeatable option |

Examples:

```bash
ai-harness --tui-mode regular --theme light
ai-harness --print --no-session "Summarize this repository"
git diff | ai-harness --print --no-session "Review this patch"
ai-harness --print --no-session @README.md "Summarize this file"
ai-harness --mode json --no-session "Review this repository"
ai-harness --list-models "sonnet 4"
ai-harness --models 'openai/o*:high,anthropic/*sonnet*:medium' --mode rpc
ai-harness --system-prompt ./SYSTEM.md --append-system-prompt "Prefer small changes"
ai-harness --continue "Follow up on the previous work"
ai-harness --session-id review-42 --name "Review 42"
ai-harness --fork review-42 --session-id review-42-alternative
```

Positional prompts are sent in order. `@path` resolves inside the startup workspace and accepts bounded UTF-8 text or PNG/JPEG/GIF/WebP images; traversal, escaping symbolic links, binary text, and oversized inputs are rejected. Redirected stdin or stdout automatically selects print mode. Unknown options are errors; use `--` before a prompt that starts with `-`.

When trusted extensions contribute options, their registered boolean/string arity decides which arguments are credentials. A literal `--api-key value` after the first positional prompt is still prompt text: it neither masks that ordinary value nor replaces an earlier actual key. Genuine CLI/environment credentials and their encoded forms remain redacted, including after interactive reload. Bootstrap guesses are used only to conservatively mask startup-error diagnostics.

Model resolution checks the complete ID before treating its last colon as a thinking suffix, so IDs containing `/` or `:` remain valid. A bare ID shared by providers resolves only when exactly one matching provider is configured; otherwise qualify it. Fuzzy lookup prefers an undated/`-latest` alias, then the lexically newest ID. Scope patterns are ordered, deduplicated and support case-insensitive `*`, `?` and bracket globs; their first available match starts the run unless `--model` selects another, and `/model cycle` plus RPC reuse that scope. Discovery is timeout- and result-bounded. Catalogues and sessions never retain `--api-key`, but command-line secrets may remain visible in shell history or process listings, so prefer provider environment variables for durable credentials.

Without a session selector, each invocation starts a new session. `--resume` requires an interactive terminal; use `--session` or `--continue` in print/JSON automation. An explicit session path wins; otherwise storage precedence is `--session-dir`, `AI_HARNESS_SESSIONS_DIR`, settings `sessionDir`, then the default directory. Incompatible selectors fail before execution. Session IDs are capped at 256 bytes, each JSONL file at 64 MiB, and discovery at 10,000 files. Files are private, no-follow and stable-read checked; append/save/delete operations are lock-serialized across cooperating processes and rewrites are atomic. Newly discovered credentials also trigger redacted rewrites of legacy session content.

The `AI_HARNESS_TUI_MODE=regular|fullscreen` variable also sets the mode. The command-line option takes priority over settings.

For terminal presentation, `editorPaddingX`, `outputPad` and `autocompleteMaxVisible` control margins and the visible completion list. `showHardwareCursor: true` uses the terminal caret in fullscreen, and `hideThinkingBlock: true` hides the reasoning display without changing the conversation. Set `markdown.codeBlockIndent` for fenced code and `markdown.mermaid` to `streaming` (default), `final` or `off`. Complete assistant Mermaid fences are rendered locally when they fit the terminal; invalid or wide diagrams remain readable source. The diagram renderer does not send data to any service.

In fullscreen, scroll the transcript with the wheel, use Alt+wheel for larger steps, or drag the scrollbar. Drag to select transcript text; double-click selects a word and triple-click a rendered line. With `fullscreenCopyOnSelect: false`, use Ctrl+X to copy the selection instead. Clipboard support depends on your terminal and platform. Set `fullscreenScrollbar` to `auto` (default), `always`, or `hidden`, and `fullscreenWheelScrollLines` to `auto` (default) or 1–100.

By default, leaving fullscreen copies the visible transcript history to the terminal’s main scrollback, but not the draft or panels. Set `fullscreenExitOutput: "resume-hint"` to leave the conversation out of scrollback and show only the exit message and resume command when available.

On compatible terminals, enhanced keyboard reporting distinguishes Shift+Enter from Enter and terminal output can show clickable HTTP(S) links and recent tool-image previews. Unknown or unsupported terminals keep text. In `settings.json`, set `terminal.hyperlinks: false` or `terminal.showImages: false` to turn those off, and `terminal.showTerminalProgress: true` to opt into the terminal’s own run-progress indicator. These settings do not change model input or machine output.

Regular mode prints startup/prompt-boundary status; fullscreen keeps it beside transcript/editor. Status shows cwd, session/file or unsaved memory, current model/thinking, loaded resources/instruction counts, and estimated effective session context (not the full system/tool wire payload). Unknown model limits remain unknown. Usage separates input/output/cache read/write: active-path accounting includes pre-compaction ancestors, while full history includes abandoned branches. Only committed provider/host usage counts, with nested usage counted once on the outer tool result; unknown costs remain unknown and a known subtotal is not a complete total. Narrow terminals stack fields; physically short fullscreen sizes show compact status or a resize hint. Grapheme widths follow conventional terminal cells, not an exact cross-emulator/font guarantee. Untrusted text cannot emit OSC/CSI side effects; delayed status cannot restore a stale prompt over a newer input/stream.

### Offline CLI Startup

Use `--offline`, or `AI_HARNESS_OFFLINE=1` (`true` and `yes` also work, case-insensitively with surrounding whitespace ignored). The flag takes no value: `--offline=false` is an error, not an online override. This process-only policy is not saved in settings or sessions and remains unchanged through `/reload`; restart to change it.

```bash
ai-harness --offline --models 'mock/*' --print "Review this text"
AI_HARNESS_OFFLINE=true ai-harness --list-models
ai-harness --offline --mode rpc
```

Startup/scoped selection, `--list-models`, interactive `/model` and RPC model listing use published/configured metadata without live discovery. Automatic credential commands are not run, even from a process cache. OAuth credentials due for refresh (expired or within the 60-second refresh window) remain unchanged and unavailable instead of refreshing. Environment keys, stored API keys and usable OAuth credentials remain eligible; suppressing a selected command does not silently fall back to a lower-priority stored key. Unknown live-only models are not invented, and this is not a complete downloaded offline catalogue.

**This is not a network firewall or a sandbox.** Explicit model turns with usable credentials may still contact their provider; explicit authentication, sharing, package actions, MCP work, tools and trusted extensions retain their normal privileges and trust checks. The environment choice is captured before extension loading, while flags use the definitive contributed-option parse: `--offline` inside prompt text stays text. No startup banner is added to print/JSON/RPC. Use OS/container network isolation when network access must actually be forbidden. The browser PWA's offline shell is a separate feature.

### Agent Settings

The CLI and RPC use AiHarness's Core settings resolver. Before trust, `AI_HARNESS_AGENT_DIR` is accepted only when its canonical path is symlink-free and outside the workspace; otherwise Core selects an independent home/XDG/UID-temporary directory or stops safely. This prevents a project from supplying its own `trust.json`, settings or credentials. The resolver reads `<agent-directory>/settings.json` and, after project trust resolves, overlays `<workspace>/.ai-harness/settings.json`. No project setting body is read before trust; a project `sessionDir` participates in storage precedence only after trust resolves. Files must be regular, hardlink-free, nonsymlink UTF-8 JSON and are capped at 256 KiB by default; invalid or unknown fields produce a warning without printing their values. Settings are read-only: AiHarness never rewrites them.

A useful starting file is:

```json
{
  "defaultProvider": "mock",
  "defaultModel": "mock-model-v1",
  "defaultThinkingLevel": "medium",
  "enabledModels": ["mock/*", "openai/o*:high"],
  "defaultTools": ["read", "bash", "edit", "write", "+grep"],
  "sessionDir": "./sessions",
  "compaction": { "enabled": true, "reserveTokens": 16384, "keepRecentTokens": 20000 },
  "retry": { "enabled": true, "maxRetries": 3, "baseDelayMs": 2000 },
  "steeringMode": "one-at-a-time",
  "followUpMode": "one-at-a-time",
  "defaultProjectTrust": "ask",
  "tuiMode": "fullscreen",
  "theme": "system"
}
```

Also implemented are exact `modelThinkingLevels`, compaction `modelOverrides`, global `defaultProjectTrust` (`ask`, `always`, or `never`), `externalEditor`, `quietStartup`, `shellPath`, `shellCommandPrefix`, literal package `npmCommand`, local extension/skill/prompt paths, `enableSkillCommands`, project `defaultTools` modifiers, `codemode`, provider network policy and trusted credential commands. Detached trusted Web runs also resolve `steeringMode` and `followUpMode` at run start through the same Core loader and scheduler. Explicit CLI options take priority. Use `/settings` to inspect effective values and `global`/`project` sources; proxy values and credential commands are never displayed. `/reload` refreshes persisted trust, settings, credentials, network/provider/model/thinking state, instructions, resources, extensions, tool defaults, queue modes, shell callbacks, package command selection and the active theme; process-only trust choices remain unchanged. Restart to change the session directory, terminal renderer kind or RPC startup defaults. Branch-summary settings control explicit navigation summaries; they never authorize automatic generation. Some terminal/Markdown preferences remain stored-only; see the [terminal settings map](../../ai/topics/cli/terminal-contract.md#per-setting-native-support-map) for active versus inactive controls.

Interactive startup supports `quietStartup: false` (default: versioned heading, hints and initial status/resources), `"header"` (heading and hints only), or `true` (no welcome or initial status). `--verbose` restores the complete startup display without saving a setting; `-v` still means version. The fullscreen frame/editor remains usable in quiet mode. The first nonempty submitted input restores live status; empty input, redraws and theme changes do not. This is startup presentation only: resource execution, trust prompts and warnings remain enabled, and print/JSON/RPC stdout stays unchanged. Changing the preference through `/reload` does not replay or hide the current conversation's status; it applies on the next start.

Configured `extensions` also supports ordered include globs, `!glob` exclusions, exact `+path` reinclusion and `-path` removal. These filter actual discovered entries before imports, including automatic and explicitly requested files; global selectors precede trusted-project selectors and each relative path uses its settings directory. Bounds refuse incomplete generations. See [extension selectors](../../contributors/en/extensions-cli.md#configured-selectors) for limits, trust and the distinction from built-in switches.

Executable discovery accepts `.js`, `.mjs`, `.cjs`, `.ts`, `.mts`, `.cts` and `.tsx`; declaration files never execute. TypeScript is transpiled directly from the admitted entry descriptor, without a static type check or implicit `tsconfig` aliases. The host's exact public Core root is available to both typed and native JavaScript modules, including late imports and cleanup. For TypeScript, `/reload` refreshes transformed dependencies; failed same-workspace candidates preserve previous registrations. Avoid autoloading both source and compiled copies. See [TypeScript extensions](../../contributors/en/extensions-cli.md#typescript-execution) for cache, trust, JSX and module-resolution limits.

A folder can declare exact extension entries with `package.json` → `aiHarness.extensions`, for example `["src/review.ts"]`. Only this manifest namespace is read; an empty list selects nothing. Declared entries replace sibling/index discovery and stay confined to that folder. Invalid/linked metadata or missing/unsafe declared entries fail without replacing the current generation; `/reload` refreshes the selection. See [directory manifests](../../contributors/en/extensions-cli.md#directory-manifests) for bounds and the distinction from installed-package resource globs.

A missing literal `-e ./review` can resolve a supported suffix; `-e ./review.js` can resolve `review.ts` when the JavaScript file is absent (also `.mjs` → `.mts`, `.cjs` → `.cts`, `.jsx` → `.tsx`). A declared module directory may use a confined `package.json` `main`. Existing files win, and exclusions/deduplication use actual resolved files. Automatic directories remain directories: missing `extensions/` never loads adjacent `extensions.ts`. See [literal module requests](../../contributors/en/extensions-cli.md#literal-module-requests) for precedence, bounds and main versus resource-root behavior.

Native JavaScript keeps Node's dependency caches: `/reload` refreshes the entry but not an already cached helper. Core root alias bookkeeping has bounded, owned hooks and a scoped CommonJS adapter; it neither replaces cache entries nor sandboxes code. See [native Core imports](../../contributors/en/extensions-cli.md#native-javascript-core-imports) for lifetime, foreign-wrapper conservation and process-restart limits.

Optional CLI/RPC capabilities use `builtin:mcp`, `builtin:codemode` and `builtin:tool-search` in `extensions`: disable one with `-builtin:name`, restore it with `+builtin:name`, or exclude a group with `!builtin:*`. Global exact removals win over additions; the last matching trusted-project modifier wins over global policy. Explicit `-e builtin:name` wins last. `--no-extensions` (`-ne`) suppresses automatic/configured/environment/package executable discovery and these capabilities, but retains explicit `-e` code, ordinary workspace tools and resource discovery. `/reload` applies interactive changes, closing disabled MCP connections; RPC needs restart. This is not an offline/no-tools/sandbox flag, and codemode still requires its separate activation settings. See [built-in switches](../../contributors/en/extensions-cli.md#optional-built-in-switches).

`thinkingBudgets` accepts safe nonnegative integer overrides for `minimal`, `low`, `medium` and `high`, for example `{ "thinkingBudgets": { "low": 3000, "high": 12000 } }`. Global and trusted-project values merge by level. Interactive, print, JSON and RPC pass a separate copy to each provider turn; `/reload` refreshes interactive settings, while RPC needs a restart. The six original Anthropic numeric profiles default to 64,000 output tokens before context allocation, with thinking defaults of 1,024/2,048/8,192/16,384 for minimal/low/medium/high. Allocation reserves 4,096 context tokens and at least 1,024 final-answer tokens; unsafe allocations fail before transport. Compatible/unknown Anthropic paths retain their separate legacy 1,024–32,768 thinking clamp. Pinned original Google/Vertex numeric profiles preserve valid explicit overrides, including 0, 1 and 127 for 2.5 Pro, without raising them to 128. Upper bounds remain 32,768 for 2.5 Pro, 24,576 for 2.5 Flash and 8,192 otherwise; unspecified levels retain their defaults (including Pro minimal 128). Unknown models and compatible subclasses keep their legacy guards. Overrides do not enable thinking or change effort-only APIs; on legacy paths, direct Core `xhigh`/`max` calls retain their separate defaults (CLI capability clamping may select `high`). These conservative limits are not complete model-capability/adaptive-dialect support or a total-token spending cap. Web/server also supports administrator-scoped budget maps and trusted-file fallback. Scoped maps replace the whole lower map: `{}` selects provider defaults and `null` restores inheritance. Prompt bodies cannot override this policy.

The original `anthropic/claude-sonnet-4-6` profile uses native adaptive effort instead: minimal → low, low/medium/high unchanged, max → max, and xhigh capability-clamped to max. Explicit off disables thinking; numeric `thinkingBudgets` is ignored. Valid explicit `ChatOptions.maxTokens` limits remain exact; omitted limits use the profile's 128,000-token output default, including off/unspecified thinking. Other original adaptive/managed profiles have their own supported levels and controls. Compatible transports retain legacy defaults: do not infer policy from a similar model name. See [provider policies](../../ai/topics/providers/providers.md) for native ownership and replay limits.

Compaction overrides use exact `compaction.modelOverrides["provider/model"]` keys. Interactive `/model` (including cycling), `/provider` and `/reload`, plus RPC `set_model`, `cycle_model` and `switch_session`, refresh the policy without restarting. Selecting a model without an override restores inherited/default thresholds; the conversation's automatic-compaction opt-out is preserved. Automatic compaction starts only when estimated effective context is strictly greater than the selected published model window minus `reserveTokens`, subject to the existing minimum-entry/safe-cut checks. `keepRecentTokens` chooses what remains; it is not the window trigger. Non-mock models without a published limit use a 128,000-token policy fallback, not a certified vendor limit; status still reports unknown limits as unknown. Estimates omit full system/tool wire overhead and do not promise overflow recovery.

In RPC, send `{"type":"reload_context_settings","id":"context-1"}` at idle to reread only `compaction` and `branchSummary` with fresh global/project trust. Success returns `data:{cancelled:false,reloaded:["compaction","branchSummary"]}`; abort/EOF/close before publication returns `data:{cancelled:true,reloaded:[]}`. Invalid settings leave the previous policy unchanged. Session opt-out is preserved, and `get_state.autoCompactionEnabled` reports the effective global/session decision. This passive operation neither calls a provider nor reloads executable resources, thinking budgets, provider/model selection or the selected session directory; restart for other RPC file settings. Safe reads/abort remain available while preparation excludes competing foreground commands.

### Project Instructions and System Prompts

AiHarness applies the same instruction resolver in interactive, print, JSON, RPC, and Web agent runs. Its user-level agent directory is `AI_HARNESS_AGENT_DIR`, or `~/.ai-harness` when that variable is unset. In that directory, and then in each trusted ancestor from the filesystem root to the startup folder, it selects the first existing filename from this priority list:

1. `AGENTS.override.md`
2. `AGENTS.md`
3. `AGENTS.MD`
4. `CLAUDE.md`
5. `CLAUDE.MD`

The agent-directory file is user-owned and may load before project trust. Before reading any project body, AiHarness inventories only bounded path metadata. In interactive mode with `defaultProjectTrust: "ask"`, it asks only when protected settings, instructions, skills, prompts, or extensions exist; print, JSON, and RPC modes without a decision safely refuse those resources. Ancestor/project files load only after trust resolution. If you run `/trust allow` inside an active CLI, run `/reload` to recompute the instructions. `--no-context-files` disables both user and project context-file discovery, but does not disable `SYSTEM.md` or `APPEND_SYSTEM.md`.

For the base system prompt, `--system-prompt` has highest priority, then trusted `<workspace>/.ai-harness/SYSTEM.md`, then `<agent-directory>/SYSTEM.md`, then the built-in prompt. Without explicit append flags, trusted `<workspace>/.ai-harness/APPEND_SYSTEM.md` takes priority over `<agent-directory>/APPEND_SYSTEM.md`. Repeating `--append-system-prompt` replaces that automatic append-file choice and preserves command-line order. An existing CLI value is read as a path; a nonexistent value is used as literal text. The Web system-prompt setting is always literal, so it cannot unexpectedly read a server path.

Instruction sources must be regular, nonsymlink UTF-8 files and are bounded per file and in aggregate. Their resolved contents are sent to the selected provider but are not copied into session settings. Review project instruction files before trusting a workspace, because they can influence model decisions and tool requests even though tool execution keeps its own trust checks.

### Shortcuts and Input

| Action | Shortcut/command |
|---|---|
| Send input, or steer an active response | Enter |
| Queue work after the active task | Alt+Enter (`Ctrl+Q` fallback) |
| Return queued text to the editor | Alt+Up |
| Complete a command, skill or prompt | Tab |
| Browse input history | Up / Down |
| Interrupt an ongoing response or shell command | Escape or Ctrl+C |
| Quit when no operation is active | Ctrl+C, Ctrl+D or /quit |
| Open $VISUAL or $EDITOR | Ctrl+G |
| Refresh the screen | Ctrl+L |
| Scroll transcript in fullscreen | Alt+Down; Alt+Up when no text is queued |

During a response, `Enter` adds steering at the next model boundary; `Alt+Enter` waits until steering and the current task settle. `steeringMode` and `followUpMode` choose whether one message or every pending message of that kind is delivered at each boundary. `Alt+Up`, `Escape`, `Ctrl+C`, or a failed run returns pending text to the editor instead of discarding it. Commands and `!` shell input are not run concurrently with an active response. A short delay distinguishes lone `Escape` from terminals that split `Alt+Enter`; idle `Escape` never exits the CLI. Some terminals reserve `Alt+Enter`; use `Ctrl+Q` there.

For multi-line input in classic terminal:

```text
/edit
first line
second line
/send
```

Use `/cancel` or `Escape` to abandon multi-line input.

Prefix input with `!` to run a command directly in the trusted workspace. Its progressive output, status and exit code are persisted in session history and added to model context. Use `!!` to keep the same history without sending the result to the model:

```text
!git status
!!git diff --stat
```

`Escape` or `Ctrl+C` stops the active process tree. Displayed and persisted output is bounded; when truncated, the CLI shows an owner-only complete-output file that expires after 24 hours. Commands reject an untrusted workspace (`/trust allow`), and child processes do not inherit environment variables whose names look like credentials. Direct CLI and Web commands use the same Core runtime; this path remains separate from the model-invoked `bash` tool.

**Windows:** these commands and RPC bash now use Bash by default. Check existing CMD or PowerShell scripts before running them. Install Git for Windows or configure a trusted shell path. See [Windows executable selection](./cli-security.md#windows-and-terminal-security-matrix).

### Conversation and Session Commands

| Command | Description |
|---|---|
| `/help` | displays built-in help |
| `/new [title]` | creates and activates a conversation |
| `/list [search]` | lists or filters conversations |
| `/switch <id-or-number>` | activates a conversation |
| `/name <title>` or `/rename <title>` | renames the active conversation |
| `/delete <id>` | deletes an inactive conversation; use `/new` or `/switch` first |
| `/clear` | clears messages from current conversation |
| `/session [-a|--all]` | displays full identity/file, active/history usage and costs, and a separate context estimate |
| `/search <text>` | searches in displayed transcript |
| `/copy` | copies last response to clipboard |
| `/quit` or `/exit` | quits AiHarness |

`/session` separates active ancestors (including pre-compaction work) from full history (including abandoned branches). Summary and authenticated outer nested usage count once; missing measurements/prices remain unknown or a known subtotal, never a free request. The context estimate is not either accounting total. `--no-session` reports memory-only state. RPC automation can request the same scope details with `{"type":"get_session_stats","includeAccounting":true}`; omitting this boolean retains legacy framing. `/switch` accepts exact IDs or complete positive numeric indexes, not malformed numeric prefixes.

If `cacheWarming` is omitted in agent settings, it defaults to `idle`: eligible models may send a billable cache-refresh request after a run completes successfully. Set `"cacheWarming": "streaming"` to limit warming to an active run, or `"cacheWarming": "off"` to disable it. `/session` shows the effective mode.

The terminal hides all four transcript notices by default. To show only summary costs, for example, put `"notices": { "compactionCosts": true }` in your agent `settings.json`. Other switches are `cacheMisses`, `cacheWarming` and `reasoningDrops`. In each file, the old `showCacheMissNotices` boolean fills missing switches. Trusted project choices override agent choices. Use `/reload`, then `/settings` to check them. Hiding notices does not stop billable cache warming.

### Provider, Model and Thinking

| Command | Description |
|---|---|
| `/provider` | displays available providers and their status |
| `/provider <name>` | selects openai, anthropic, google, local, azure, vertex, bedrock or mock if available |
| `/model` or `/model list` | displays the current model and active provider catalogue |
| `/model <[provider/]name[:thinking]>` | chooses an exact/fuzzy model, including across configured providers |
| `/model cycle` | switches to the next model in the ordered `--models` scope, or the active provider catalogue |
| `/thinking [off\|minimal\|low\|medium\|high\|xhigh\|max]` | displays or changes thinking level |
| `/credentials` | lists credential descriptors and origins without values |
| `/credential reveal <provider>` | reveals one value only in an interactive local terminal |
| `/login <provider>` | starts a bounded OAuth Device Flow if configured |
| `/logout <provider>` | removes that provider's memory/encrypted credential |
| `/config` | displays session location |
| `/settings` | displays effective agent settings and source scopes |

Actual support for a thinking level depends on the provider and model.

The interactive terminal warns once when you select the native Anthropic subscription connection: usage through AiHarness may be billed per token outside your Claude plan limits. This is not a balance check or a bill. To hide the warning, set `"warnings": { "anthropicExtraUsage": false }` in agent settings.

For `/login openai`, set:

```bash
export AI_HARNESS_OAUTH_OPENAI_DEVICE_URL='https://.../device'
export AI_HARNESS_OAUTH_OPENAI_TOKEN_URL='https://.../token'
export AI_HARNESS_OAUTH_OPENAI_CLIENT_ID='...'
export AI_HARNESS_OAUTH_OPENAI_SCOPE='...' # optional
```

The prefix follows the form `AI_HARNESS_OAUTH_<PROVIDER>_*`. With `AI_HARNESS_MASTER_KEY`, credentials are encrypted in the independently trusted agent directory. Environment, trusted `providerApiKeyCommands` and explicit CLI credentials may remain process-local without it, but `/login` refuses before network access unless the encrypted persistent store is available. Resolution order is provider environment variables, trusted credential commands, memory, then encrypted storage. A credential command is executable configuration: its bounded stdout is cached only in memory.

Provider network settings are applied at runtime:

```json
{
  "transport": "websocket-cached",
  "httpProxy": "http://127.0.0.1:8080",
  "httpIdleTimeoutMs": 300000,
  "websocketConnectTimeoutMs": 15000,
  "retry": {
    "provider": { "timeoutMs": 300000, "maxRetries": 1, "maxRetryDelayMs": 5000 }
  },
  "providerApiKeyCommands": {
    "openai": "security find-generic-password -w -s openai"
  }
}
```

`auto` uses OpenAI Responses WebSocket with a bounded per-session cache when supported and falls back to SSE only before the first WebSocket event. HTTP(S) proxying, handshake/request/idle deadlines and retry delays are bounded; failures never echo URLs, remote bodies, headers or proxy credentials. Known runtime secrets are removed from sessions, tools, shell/terminal output, diagnostics, JSON/RPC, HTTP, SSE and WebSocket output, including encoded values or values split across chunks. The exact local `/credential reveal` command is the only intentional exception.

### Built-in Coding Tools

The CLI and Web agent use the same tool implementations from the Core package:

| Tool | Purpose |
|---|---|
| `read` | reads a text-file window with `offset` and `limit` |
| `grep` | searches files for a regular expression or literal string |
| `find` | finds files by glob |
| `ls` | lists a directory |
| `edit` | applies exact, unique, non-overlapping text replacements |
| `write` | creates or completely rewrites a file |
| `bash` | runs a bounded shell command in the workspace |
| `powershell` | Windows equivalent, available only on that OS |

By default the model receives `read`, `bash`, `edit`, and `write`, plus loaded extension tools; `grep`, `find`, and `ls` are opt-in. The `defaultTools` agent setting can replace or modify that list. `--tools <names>` replaces the selection, `--exclude-tools <names>` removes names afterward, `--no-builtin-tools` keeps only extension tools, and `--no-tools` disables all defaults. `/tools` marks inactive tools, and `/reload` reapplies the policy to the new extension generation. Agent settings `shellPath` and `shellCommandPrefix` affect both this `bash` tool and direct `!`/`!!` commands.

Every path is canonicalized inside the directory from which the CLI started; escaping symlinks and traversal are rejected. Reads and searches do not execute code. `bash`, `edit`, and `write` require resolved trust. A folder with no protected project resource is allowed for the current process without saving a marker; once such a resource appears, `/reload` resolves trust again and blocks or asks on the next interactive launch. Otherwise approve explicitly:

```text
/trust allow
/tools
/tool read {"path":"README.md","offset":1,"limit":80}
```

File reads, searches, listings, and command output are bounded so they cannot exhaust the model context. The `read` tool remains text-only, but startup `@image.png` inputs use the shared multimodal message/provider pipeline.

### Branches and Context

| Command | Description |
|---|---|
| `/compact [instructions]` | summarizes a long conversation with the active provider |
| `/summarize-branch [session-id] [instructions]` | saves a summary without deleting messages |
| `/fork <session-id> [message-index] [title]` | creates a branch from a message |
| `/clone <session-id> [title]` | copies the active branch with fresh identities and required context |
| `/tree [branch-id]` | displays the tree and branch summaries |
| `/navigate [entry-id] [--summarize\|--no-summary] [--instructions "focus"]` | lists entries or moves within the current journal, optionally summarizing the abandoned branch |

Compaction requires a configured provider and at least three messages.

For navigation, run `/navigate`, copy an entry ID, then choose `/navigate <id> --no-summary` or `--summarize`. No flag leaves the position unchanged and asks you to repeat with a choice. `branchSummary.skipPrompt: true` in settings defaults to **no summary**; it never authorizes an automatic provider request. `branchSummary.reserveTokens` sets the requested summary reserve (default 16,384). `--instructions "focus"` requires `--summarize` and adds your focus to the summary instructions.

Summaries use the current configured provider without tools and preserve the abandoned journal. The destination receives the summary as its new child; subsequent conversation uses that path, appropriate compaction/custom context and complete tool groups, not the abandoned branch. No-summary navigation needs no provider. Esc/Ctrl-C cancels unpublished generation; an already admitted disk write cannot be undone. If concurrent work changes the source, navigation reports it as stale rather than overwriting that work. RPC uses explicit `navigate_tree` with `entryId`, optional strict boolean `summarize` and optional `customInstructions`/`replaceInstructions`; abort/EOF also cancel pending admission.

Automatic compaction rechecks cancellation, the active branch and local policy before publishing a summary, including after waiting for a non-cooperative summarizer or a queued session mutation. Rejected late output cannot replace context or report success. Cancellation does not undo a persistence operation that has already started; a non-cooperative callback/store can delay settlement.

### Import, Export and Sharing

```text
/export json [path]
/export markdown [path]
/export jsonl [path]
/export html [path]
/import <file.jsonl>
/share [duration-in-hours]
/bug [description]
```

Without a path, slash exports are created inside the active trusted workspace, using a sanitized title and timestamp. Explicit destinations stay within that workspace. The `/import` command accepts JSON containing an array of sessions or JSONL with one message per line.

Exports, `/share` and `/bug` emit fixed privacy notices: registered-secret redaction does not remove every private value. Review before sharing/submitting. Standalone export notices use stderr; RPC HTML returns an additive `data.warnings` array alongside `path`, not a new event or pre-write confirmation. See [CLI security](./cli-security.md) for exact channels, offline/proxy limits, shell aliases and Windows/terminal guidance.

**/share** requires the AiHarness server. By default, the CLI calls it on `http://127.0.0.1:3080`. Useful variables are:

```bash
export AI_HARNESS_SERVER_URL='http://127.0.0.1:3080'
export AI_HARNESS_AUTH_TOKEN='...'       # if the server is protected
export AI_HARNESS_ISSUES_URL='https://github.com/Fidigi/AiHarness/issues/new'
```

Share links expire after 24 hours by default; accepted duration is limited to 1–168 hours and links are lost on server restart. The CLI refuses remote plain-HTTP server URLs, embedded URL credentials and redirects; use HTTPS for every non-loopback server. Its response is size-bounded and validated before display.

### Skills and Prompts

The CLI discovers `SKILL.md` files in:

- `~/.agents/skills/` and `<agent-directory>/skills/` (default: `~/.ai-harness/skills/`);
- trusted `<project>/.agents/skills/` and `<project>/.ai-harness/skills/`;
- additional user/project `skills` selectors from `settings.json`.

Every CLI skill requires YAML frontmatter with `name` and `description`. The normalized `name` must match the containing directory, and optional `disable-model-invocation` is strictly Boolean.

Example `~/.ai-harness/skills/review/SKILL.md`:

```markdown
---
name: review
description: Review and correct text
disable-model-invocation: false
---

Correct spelling, grammar and briefly explain changes.
```

Commands:

```text
/skills
/skill:review Text to review
```

Markdown prompts are searched in `<agent-directory>/prompts/` (default: `~/.ai-harness/prompts/`) and trusted `<project>/.ai-harness/prompts/` and `<project>/prompts/`. Settings `skills`/`prompts` paths resolve from their declaring settings directory and support ordered plain or `+` includes, exact `-` exclusions, and `!` glob exclusions. Resource files are symlink-free, UTF-8, and capped at 1 MiB. Use a quoted `+path` selector for an exact file/directory containing glob metacharacters, for example `--prompt-template '+./review[1].md'`. This never grants project trust: a child named `..private` is still inside the project. The declaring settings directory stays literal even if its name contains brackets or other glob metacharacters; only the configured pattern is glob syntax. Automatic roots, enabled package paths, and the cwd anchoring a relative CLI selector are literal too. `/reload` refreshes interactive settings; RPC needs a restart. Absolute patterns under their declared base preserve that base too. Core's legacy flattened strings retain the configured cwd/agent/home root when the consumer supplies the same roots; arbitrary outside-base and nested patterns remain globs, not guessed literal directories. Use scoped selectors or exact `+` for other literal identities.

`--no-skills` (`-ns`) and `--no-prompt-templates` (`-np`) skip automatic, settings and package discovery of that resource kind, **not** repeatable explicit `--skill` / `--prompt-template` paths. Explicit paths still require ordinary project trust and safe-file checks. Interactive `/reload` keeps this process-local choice and refreshes explicit contents; changing settings cannot reenable suppressed discovery. These flags do not disable instructions, tools, themes, warnings or trust checks. Print/JSON still send positional slash text literally; resource-command expansion belongs to interactive and RPC input.

```markdown
---
name: code-review
description: Code review
---

Review $1 with the following context: $@
```

After `/reload`, use `/prompts` then `/code-review file.ts additional constraints`. Supported parameters are `$1`, `$2`, `$@`, `${1:-value}` and `${@:-value}`.

### Extensions and Project Trust

User extensions are loaded from `~/.ai-harness/extensions/`. Extensions from `<project>/.ai-harness/extensions/` are blocked until the project is approved:

```text
/trust status
/trust allow
/reload
/extensions
/tools
/tool name {"parameter":"value"}
```

`/trust allow-parent` allows the parent directory and descendants, `/trust refuse` saves an exact refusal, `/trust forget` removes only the exact decision, and `/trust list` displays allows and refusals. The decision nearest the project wins, so an exact refusal can block an inherited parent allow and vice versa. Legacy aliases `/trust add` and `/trust remove` remain accepted; the latter now saves an explicit refusal. Run `/reload` after changing a decision. An extension can register commands, tools, providers, lifecycle hooks and text panels for fullscreen mode. It runs with the same privileges as the CLI: only approve verified code. See [extensions-cli.md](../../contributors/en/extensions-cli.md) to develop a CLI extension and [extensions-web.md](../../contributors/en/extensions-web.md) for the Web UI bridge.

### Custom Theme and Keybindings

A custom theme is a JSON file:

```json
{
  "name": "my-theme",
  "mode": "dark",
  "colors": {
    "accent": "#22d3ee",
    "user": "#4ade80",
    "assistant": "#f8fafc",
    "warning": "#facc15",
    "error": "#f87171",
    "muted": "#94a3b8"
  }
}
```

Load it with `--theme ./my-theme.json`, switch live with `/theme [name]`, or use `--theme system`. The system theme immediately uses a readable fallback, asks a TTY for foreground/background and ANSI colors for at most 100 ms, then accepts valid late palette and light/dark notifications. Probe replies are filtered out before readline/fullscreen key handling. Custom themes may also define bounded `vars`, rich Markdown/tool/syntax tokens, named colors, ANSI indices `0`–`255`, and optional export colors. A theme path inside the workspace is blocked until project trust even when selected explicitly. Selection follows `--theme`, then nonempty `AI_HARNESS_THEME`, then trusted project/global `theme` settings, then `auto`. `COLORFGBG` remains an automatic appearance input.

Themes are discovered from `<AI_HARNESS_AGENT_DIR>/themes/` (by default `~/.ai-harness/themes/`) and trusted `.ai-harness/themes/`, enabled packages, and each settings file's `themes` array. Settings paths resolve from the declaring directory: plain paths/globs add JSON files, `+path` adds exactly, `-path` removes a path/subtree, and `!glob` excludes matches. Directories are shallow unless a glob explicitly descends. Within a scope, package and settings sources follow the automatic root; trusted project sources override global ones, and explicit `--theme-source` paths come last. Select a discovered file by its filename stem: `--theme ocean` for `ocean.json`.

Use `--no-themes --theme-source ./palettes --theme ocean` to skip automatic sources while retaining an explicit directory. The switch does not disable built-ins, direct file selection (via `--theme` or a saved `theme` value), extensions or tools, and does not grant project trust. `/reload` refreshes discovery and settings-driven selection; a manually selected theme keeps its selection. `/theme` lists provenance and marks the actual active file, including a directly loaded palette. Same-name files do not all appear active. Discovery is metadata-only and rejects overflow (1,000 requests, 512 final custom candidates); selected bodies still undergo the existing 256 KiB stable-file and palette validation. A failed reload reports the error and retains the already rendered palette, without retaining the failed candidate catalogue. These are terminal options, not Web themes or an RPC palette API.

The complete [theme schema](../../../packages/cli/schemas/theme.schema.json) is installed at `@ai-harness/cli/dist/schemas/theme.schema.json`, beside the keybinding schema. Associate it with theme files in your editor: it covers all 58 color tokens, variables, appearance/legacy mode and the three optional literal export colors. Omitted colors inherit the built-in palette. Runtime additionally checks stable-file trust, UTF-8/UTF-16 limits, exact variable references and cycles; editor validation is not permission to load a project file.

Regular and fullscreen terminals load `<agent-directory>/keybindings.json` by default. `AI_HARNESS_KEYBINDINGS` selects a literal alternative; a workspace-located file still requires project trust. Save a strict JSON array and use `/reload` to replace its complete custom layer. Invalid same-source reloads retain the last valid layer. F1 or Alt+K opens the passive all-action view with filter/paging and draft/caret restoration. See [terminal keybindings](./terminal-keybindings.md) for all 29 actions, grammar, reserved safety keys, real history paging, packaged schema and limits.

For example, add help and clear chords:

```json
[
  { "id": "help", "keys": ["ctrl", "h"], "action": "app.help" },
  { "id": "clear", "keys": ["ctrl", "k"], "action": "terminal.clear" }
]
```

```bash
export AI_HARNESS_KEYBINDINGS="$HOME/.ai-harness/keybindings.json"
```

### Model Output Limits

When the provider explicitly reports an output limit, `--print` preserves the available final text (possibly empty), writes `Warning: Model output limit reached; the response may be incomplete.` to stderr, and exits **1**. JSON mode keeps its JSONL records, emits the same stderr warning and exits 1. A later successful positional prompt does not erase an earlier limit. Text and measured usage remain in the session when persistence is enabled.

JSON/RPC assistant messages report `stopReason: "length"`, including RPC history. RPC remains available for later commands; a successful prompt acknowledgement means accepted, not a complete answer. No automatic retry is introduced. Ordinary text mentioning “length” and truncated tool results are not model output-limit signals.

### Invalid Tool Arguments

If a text-argument provider returns malformed final JSON for a tool call, AiHarness refuses the entire response’s tool batch before running even its valid calls. Print/JSON exit 1 with `Error: The provider tool arguments were invalid JSON.` on stderr; JSON/RPC keep their existing error-message and settled records. RPC stays available, and the SDK reports a failed run. Already streamed text may remain visible, but is not proof that a tool ran.

An ordinary agent turn does not automatically retry this protocol error, including before the first text delta. You may send a new explicit prompt. Empty no-argument forms and valid JSON retain their existing behavior; tool-specific schemas and permissions still apply. The diagnostic does not include the malformed argument body. This covers OpenAI-compatible chat/stream, OpenAI Responses SSE/WebSocket and Anthropic streaming, not a new validator for every extension/provider.

### JSON Event Mode

JSON mode writes exactly one LF-delimited JSON object per stdout record and exits after all supplied prompts:

```bash
ai-harness --mode json --no-session "List the important files"
```

The first record is a version-3 session header. It is followed by agent, turn, message, text/reasoning update, tool execution/result, retry, compaction, usage, error, and settled records as applicable. Completed `message_end` values are authoritative. Diagnostics and extension logs use stderr, so stdout can be piped directly to a JSONL consumer. Read the stream continuously and split records only on LF.

When an OpenAI-compatible delta (including Azure/local) carries both reasoning and answer text, reasoning updates precede text updates. The shared agent turn does the same for a combined extension callback. Distinct events keep their input order; this is not global transcript sorting, and independent redaction buffering is unchanged. JSON/RPC retain their existing record types and per-message block indexing; print still writes only the final answer.

Tools may report version-1 replacement progress snapshots through `context.onProgress`. JSON/RPC expose `tool_execution_update.partialResult.details.toolProgress` with host-issued tool IDs, increasing sequence and bounded text/JSON details. Awaiting the callback applies backpressure; ignored floods coalesce and omissions are reported. Oversized strings are suppressed rather than exposing a possibly secret prefix. Details never authorize billing, store writes or tool activation. The last accepted snapshot is persisted once with completed/failed/cancelled state in the outer result’s `metadata.toolProgress`; cancellation suppresses late updates. Print mode remains final-text-only. Running updates are rebuildable, not a crash-durable per-update journal.

### RPC Mode

RPC mode reads strict LF-delimited JSON requests from stdin and writes correlated responses plus asynchronous events to stdout:

```bash
ai-harness --mode rpc --models 'openai/o*,anthropic/claude*' --session-id automation-run --name "Automation run"
```

Canonical requests use `type` and an optional string `id`:

```json
{"type":"get_state","id":"state-1"}
{"type":"prompt","id":"prompt-1","message":"Review this repository"}
{"type":"follow_up","id":"follow-1","message":"Summarize the findings"}
```

Responses use `type: "response"`, repeat the command and ID, and contain `success` plus either `data` or `error`. Prompting streams the same agent/turn/message/tool events as JSON mode but without a session header. RPC also supports prompt images and discovered prompt/skill expansion; immediate extension commands; next-turn steering, later follow-ups and abort; bounded cached configured-provider model listing/switching and ordered exact/fuzzy/glob `--models` cycling with per-entry capability-clamped thinking; session creation, switching, in-place forks, clones and nested raw-history projections; cache-aware message/compaction usage without invented unknown-model prices; provider/summarization retry events; trusted bash with incremental correlated output and, when truncated, a private `fullOutputPath` or a `fullOutputError` code if the log could not be saved; HTML export; and extension dialog request/response records. A storage error does not mean the command failed: check its exit code before repeating any action. Read stdout continuously and split only on LF; protocol writes and built-in provider chunks are awaited, and non-cooperative extension streams are bounded.

Normal startup selectors such as `--continue`, `--session`, `--session-id`, `--fork`, `--session-dir`, `--name`, and `--no-session` apply, as do agent settings for models, thinking, tools, resources, queues, retry and compaction. `--resume` is interactive-only, so use `--session` in RPC. **Breaking change:** the former `{id,method,params}` engine has been removed; requests containing `method` or `params` receive fixed `INVALID_REQUEST` / `Legacy method/params RPC is not supported. Use type commands.` without execution. Send canonical `type` commands instead. JSON payloads are limited to 32 MiB UTF-8 (excluding LF/terminal CR); accumulated and pending handler input is bounded at 64 MiB with read backpressure. Individual overflow closes input, emits body-free `RPC_FRAME_TOO_LARGE` on stderr and exits nonzero after cleanup; already-admitted writes are not rolled back. Diagnostics always use stderr, trusted shell children do not inherit credential-like environment variables, and retained full-output files are private and expire after 24 hours by default.

### TypeScript Session SDK

`@ai-harness/core` exports `createAgentSession` (Core API 2; `fetchWithRetry`, `formatDate` and `deepClone` removed without shims) for an explicit built-in provider config or borrowed provider instance. Trust defaults to denial and is checked freshly within canonical allowed roots. Omit `store` for true memory, or supply `JsonlSessionStore`/a structural `SessionStore` for persistence and resume. Factory/read operations do not discover resources/models, load executable extensions/MCP or run credential commands.

`prompt` starts detached work; `promptAndWait` awaits it. Stop acknowledges cancellation: await `wait()` for durable interrupted results/usage. History/settings mutations are refused while busy. Reads/events return detached redacted snapshots; forks/clones share owned runtime resources, so dispose every handle. Explicit resource expansion returns text, and compaction requires a supplied summary/callback. Unsupported OAuth/discovery/loading/shell/provider-switching capabilities are not implied. Host callbacks/stores are trusted integrations, not sandboxed.

See the [complete bilingual SDK reference and mock example](../../../packages/core/src/sdk/README.md) and [contributor guide](../../contributors/en/session-sdk.md) for options, methods, secrets, ownership and genuine built-package validation.

## Using the Web Interface

In normal use, `ai-harness-web` serves the React interface, API and SSE streaming from a single process and port. Providers can independently use outbound Core WebSockets.

**Breaking change (2026-11-17):** legacy `/api/chat`, `/api/chat/stream`, `/api/chat/compact` and inbound `/api/chat/ws` are retired without an adapter. Authenticated requests receive HTTP404 `{error:"Not found"}`, without an upgrade or provider dispatch. Use detached `/api/agent/runs` and session state/events/compaction. Accepted conversations remain detached from HTTP disconnect. The old transport selector is removed; its saved preference is ignored. Journal/settings migrations and outbound provider WebSockets remain supported.

### Starting Up

```bash
ai-harness-web
```

The server listens only on `127.0.0.1:3080` by default and opens the browser automatically.

Available options:

| Option or variable | Function | Default |
|---|---|---|
| `--help`, \`-h\` | displays help without starting | — |
| `--port <port>`, \`-p <port>\` | chooses HTTP port | 3080 |
| `--hostname <host>`, \`-H <host>\` | chooses listen address | 127.0.0.1 |
| `--no-open` | prevents browser opening | browser opened |
| `AI_HARNESS_WEB_PORT` | port, with aliases WEB_PORT and PORT | 3080 |
| `AI_HARNESS_WEB_HOSTNAME` | address, with alias WEB_HOSTNAME | 127.0.0.1 |
| `AI_HARNESS_WEB_NO_OPEN=1` | prevents browser opening | unset |

Examples:

```bash
ai-harness-web --help
ai-harness-web -p 8080 -H 0.0.0.0 --no-open
```

### Launching from Sources

Without global installation, launch from the repository root:

```bash
npm run web
```

For development with server auto-reload:

```bash
npm run dev:web
```

In both development modes, the API listens internally on `127.0.0.1:3099` and Vite proxies `/api` and WebSockets from port 3080.

Screenshots in this guide show the current interface with synthetic data, mostly in English and the light theme. Labels follow the language selected in the application; see the [screenshot inventory](../../screenshots/README.md) for provenance and refresh instructions.

To explore the interface without a key:

![Workspace trust dialog, light theme](../../screenshots/01-workspace/trust-dialog-light.png)

1. choose or confirm the workspace in the sidebar;
2. explicitly approve the project after verifying its path;
3. click **+** to open a local draft;
4. keep **Mock** provider in **Settings → Models → AI Provider**;
5. send `Hello`: the session is only created on the server at this point.

In the trust dialog, **Cancel** leaves the current selection unchanged. **Use without trusting** selects the project but does not approve it: saved history remains readable and you can draft a message, but you cannot send it.

### Default Workspace and Recovery

The server takes its default from `AI_HARNESS_DEFAULT_CWD` or its launch directory. Relative defaults resolve from that launch directory; `~` denotes the server user's home. Defaults and custom selections undergo the same allowed-directory validation. The sidebar/recent list may shorten home paths to `~`, but the browser saves and revalidates the canonical absolute cwd, never that display label. Selecting a folder does not approve it.

If the saved choice and default are unavailable, the sidebar explains the failure and offers **Choose a workspace**. Select an existing allowed directory; old saved choices are preserved until successful validation. With separately configured valid `AI_HARNESS_ALLOWED_ROOTS`, the server can start without a valid default, without choosing another root or loading optional extensions. After choosing a valid folder, explicitly reload resources when needed. If the allowed roots themselves are unavailable, correct the server configuration and restart; the browser cannot widen them.

### Configuring Web UI

Open **Settings** at the bottom of the sidebar or with `Ctrl+,` (`⌘,` on macOS). Settings opens as a dialog over chat with seven categories: **General**, **Models**, **Skills**, **Tools**, **Plugins**, **Child agents** and **MCP**. The **Models** and **Skills** shortcuts at the bottom of the rail open their sections directly. Change **Language** in **General → Appearance**. On smaller screens, use the category list; **Back…** buttons return to the section or resource list.

| Path | Purpose |
|---|---|
| **General → Appearance** | Theme, content width, font and send key |
| **General → Behavior** | Global/project defaults and keyboard shortcuts |
| **General → Notifications / Access / About** | Alerts, Web session and versions |
| **Models → AI Provider** | Active provider, built-in provider keys and on-demand account usage |
| **Models → Provider connections and custom providers** | Status, sign-in, testing and compatible providers |
| **Models → Model** | Model selection and catalogue |
| **Models → Custom models** | Custom model declarations |

Select a resource in its list to inspect its detail: cards are no longer all shown simultaneously. **Close** or `Escape` returns to chat; unsaved changes may require confirmation. Positions are remembered per folder, not unsubmitted fields; see [Settings navigation](./settings-navigation.md).

To see provider-reported balances or limits, open **Models → AI Provider → Account usage and balances**, choose a configured connection and click **Check account usage**. This contacts only the provider’s official account endpoint using the credential stored on the server. Nothing is queried automatically. A stale result is not a live balance; check again to refresh it. These figures are separate from the cost estimates shown for conversations.

Settings allows:

- selecting the active provider, registering a key with the server and tracking connection/usage;
- launching a configured OAuth Device Flow, then reconnecting or disconnecting the provider without exposing its token;
- creating, testing and deleting compatible providers and custom models, then importing announced models;
- administering the published or discovered catalog, its capabilities/prices, activation and global/project defaults;
- configuring presets and actually available tools, including PowerShell on Windows;
- reviewing skills by scope, authorizing their invocation and installing/updating from a registry;
- inspecting and editing redacted MCP configuration, explicitly testing one configured stdio/HTTP server, or previewing and importing/replacing reviewed pasted entries;
- explicitly installing and administering global or project packages/plugins, their versions and resources;
- configuring subagent profiles and their global/project scope, then monitoring child agents;
- choosing System, Light, Dark, Mist, Rose or Pine themes;
- adjusting content width, font size and thinking expansion;
- enabling sound, browser notifications, Web Push and selection actions separately;
- restoring or hiding the sidebar and explorer;
- reconfiguring keyboard shortcuts, detecting conflicts and resetting to defaults;
- applying a Bearer token to the current tab or logging out of the Web session;
- viewing Web/agent versions, explicitly checking the latest release and opening its notes without auto-installation.

In **Models → Model**, expand **Manage model catalogue**, filter and select a row to inspect its reasoning/image/tool capabilities. You can then activate that entry or use **Enable displayed**/**Disable displayed** for one provider or all displayed groups. Only changed visible rows are submitted in one batch; hidden rows and inherited/unrelated settings remain intact. Filter a group exceeding 500 changes. Ordered outcomes report changed, unchanged and failed entries. After a failure or navigating away during a save, refresh canonical state rather than assuming rollback; see [resource group controls](./resource-batches.md). **Refresh catalogue** re-triggers server-side discovery: local OpenAI/Ollama-compatible servers are queried via their models endpoint, then merged with a minimal published catalog and configured model. Discovery failure keeps the last valid result and the published catalog remains available.

![Published and discovered model catalogue, light theme](../../screenshots/05-settings/model-catalog-light.png)

Activation is recorded with qualified identifiers `provider:model`. From a workspace, it creates project scope; without a project, the API uses global scope. Provenance displays in the panel. Disabled or unavailable models remain visible for administration but disappear from chat selector suggestions. Only activated **and** available models from the current provider are offered there. Under authentication, viewing requires user role and any modification demands `configuration` admin capability.

For local, Azure, Vertex or Bedrock providers, prefer server environment variables since they carry URL, project, region or model requirements too. The catalog and its cache contain no keys, auth headers or other credentials.

#### Authentication, Custom Providers and Models

**Models → Provider connections and custom providers** lets you select a built-in or custom provider, then shows its effective method (environment, key, OAuth or none), cumulative usage and available actions. Depending on the provider, sign-in uses a device flow or a native browser/PKCE flow. Human instructions appear in Settings; tokens, private device codes and verifiers stay server-side. Native custom integrations include Anthropic/OpenRouter browser login, Kimi/Meta/xAI device login, and separate guarded Copilot/Codex flows; availability depends on the configured dialect, not its display name. For generic operator device integration, configure before startup:

```bash
export AI_HARNESS_OAUTH_OPENAI_DEVICE_URL='https://.../device'
export AI_HARNESS_OAUTH_OPENAI_TOKEN_URL='https://.../token'
export AI_HARNESS_OAUTH_OPENAI_CLIENT_ID='...'
export AI_HARNESS_OAUTH_OPENAI_SCOPE='...' # optional
```

Replace OPENAI with the provider name in uppercase. OAuth endpoints must be HTTPS, without embedded credentials. Cancellation invalidates the local Device Flow; reconnecting replaces the previous token.

In that same section, **Create or edit a compatible provider** accepts a stable identifier, name, HTTP(S) URL without userinfo/query/fragment, a supported dialect (including OpenAI Chat Completions, OpenAI Responses, Anthropic Messages and Google Generative Language), optional key and JSON headers. You can test connectivity, import announced models, disconnect or delete entries. This browser form never supplies or starts a credential command; only an operator-owned trusted `providerApiKeyCommands` setting can do so on the host.

**Models → AI Provider → llama.cpp router** is available to administrators when the host operator starts AiHarness with `AI_HARNESS_LLAMA_ROUTER_URL` pointing at an existing router on `127.0.0.1` or `::1` in the Server's network namespace. `AI_HARNESS_LLAMA_ROUTER_KEY` is optional. Refresh lists current router state; Load and Unload affect only the model you confirm. To use the model for chat, configure the local inference provider separately (for example `LOCAL_BASE_URL` ending in `/v1`). AiHarness does not install or start llama.cpp.

Search Hugging Face, choose a repository and GGUF quantization, and confirm Download. The router transfers the files. Gated models require separate access configured on the router, even if AiHarness uses `AI_HARNESS_LLAMA_HF_TOKEN` for metadata. Cancel download asks the router to stop your current in-progress job. Downloads are not silently started, resumed, loaded or removed. Before displacing models on a shared router, check who is using them.

**Models → Custom models → Create a custom model** lets you add any provider an ID and name, reasoning/image/tool capabilities, context window, max output, per-million-token input/output/cache prices and JSON compatibility settings. Custom metadata takes precedence over the published catalog. A connectivity test explicitly validates the entry; a model without tool calls disables tools for the run.

In **General → Behavior**, **Provider and model defaults** sets provider, model, thinking level and tool preset at global or project level. Only edited fields are saved, so changing reasoning does not overwrite a separately saved model. Open the Model or Thinking scope label below the composer to save the current choice as a global new-session default, including during a run. Project/environment overrides produce a warning; current history and active requests are unchanged. New drafts inherit the effective defaults. Invalid thinking levels and unreadable settings are refused without replacement. An empty value means "inherit"; effective value and provenance remain visible. A value imposed by environment is locked. **Tools** follows same scopes, lists actually registered tools and offers `configured`, `chat-only`, `read-only`, `default` and `full` presets. PowerShell is unavailable outside Windows and disabled by default even on Windows.

Metrics aggregate all provider turns including intermediate tool turns, compactions, titles and summaries. They distinguish input, output, cache read/write and cost calculated with custom or published prices. The server restores them from `usage-metrics.json` at restart.

The **Skills** section gathers discovered documents under **Project**, **Global**, **Configured paths** and **Packages**. Each line shows name, description, file, source, optional version and trust level. Filter applies to name, description and source; **Refresh skills** re-triggers bounded discovery. Server sources are `~/.agents/skills`, the data directory `skills/` and `packages/`, paths explicitly listed in `AI_HARNESS_SKILL_PATHS`, then `.agents/skills` and `.ai-harness/skills` of workspace.

A checked box authorizes the model to load this skill with read-only `load_skill` tool; it launches or installs nothing. Individual and group controls update only valid invocation frontmatter and merge any existing allowlist at the current project level, or globally without a project; provenance remains visible. **Enable displayed**/**Disable displayed** sends only changed filtered rows for Project/Global or one configured/package source, up to 500 selectors. Invalid entries fail independently. Body/comments/line endings/mode and hidden entries are preserved; effective no-ops do not rewrite files. Global/package/path document edits may also affect other workspaces. After write/rollback uncertainty, refresh canonical state before retrying; an intervening writer is never blindly overwritten. See [resource group controls](./resource-batches.md). A project skill remains locked and uninvocable before explicit workspace approval, even if its frontmatter enables it by default. On duplicate names, invocation prioritizes project, configured path, package then global. The catalogue contains metadata only. Explicitly opening a skill's instructions fetches bounded, redacted Markdown through a separate authenticated read, rechecks current trust and does not enable model invocation. Under authentication, reading is accessible to user role but modification demands `configuration` capability.

Set `AI_HARNESS_SKILL_REGISTRY_URL` to an HTTPS index to open **Skill registry**. The panel searches metadata, installs at global or project scope, reports newer versions and applies update or all of the scope. Each registry entry must provide a `downloadUrl` HTTPS and SHA-256 of `SKILL.md`. Server limits index and documents, refuses redirects, embedded credentials and symlinks, verifies digest then atomically replaces installed version. Project installation requires approved workspace and reloads catalog without transmitting instructions to browser.

### Code Mode

**Tools and presets › Code mode sandbox** shows a cached QuickJS self-test. Reading Settings does not run a script. Select **Automatic** for eligible indirect tools or **Always on**, choose `on` (normal tools plus the helper) or `only` (nested-callable tools through the helper), and set an inline declaration budget of 0–3000 estimated tokens. Save at Global or Project scope; project values override global ones. Allowlists, exclusions and presets remain authoritative: chat-only disables the helper, read-only restricts nested calls, and unavailable or unselected built-ins show a visible reason. Failed sandbox health disables activation.

For CLI/JSON/RPC opt-in, include `codemode` and the permitted nested tool names in `--tools` or `defaultTools`; trusted `codemode.mode` and `codemode.inlineBudget` settings tune presentation. The model calls the helper with an async JavaScript body, for example:

```javascript
text(await tools.read({ path: "README.md" }));
store("cursor", { page: 2 });
```

Nested tools return redacted text. Scripts can use `Promise.allSettled`, `ALL_TOOLS`, `searchTools`, `describeTool`, `describeNamespace`, `text`, console, `return`, `exit`, and JSON `store`/`load`. Store changes follow the active session branch and publish only on success; failure or cancellation does not publish new values. Do not use it as a secret vault.

The disposable QuickJS VM has no ambient Node, filesystem, network or timers. Limits include 10 seconds (including preparation), 32 MiB VM memory, a 256 KiB stack, 10,000 interrupt callbacks, 64 bridge operations, four simultaneous calls, 64 KiB source/input/output and 256 KiB cumulative nested results. Store limits are 128 keys, 64 KiB per value and 256 KiB total.

Model helpers use **only the current provider**, never credentials supplied by the script. `await models.getAvailableOfType('classifier')` lists virtual/native classifiers; `await models.classify({model: id, input: 'text', labels: ['safe', 'unsafe']})` returns a validated label and optional usage. The configured chat model supplies a virtual classifier. Image-capable providers expose `getAvailableOfType('image')` and `generateImages({model: id, prompt: 'description', count: 1, size: '256x256'})`, returning base64 PNG/JPEG/WebP data and optional usage. Native OpenAI Chat supports `dall-e-2`/`dall-e-3`, not Azure; DALL-E 3 accepts one 1024×1024 image here. Extensions can add native models. Availability is rechecked per request. Model input is capped at 32 KiB, classification at 100 distinct labels, image output at four images / 8 MiB decoded. Image data also shares the sandbox’s 256 KiB cumulative result limit: larger results fail, and remote image URLs are never fetched. Calls already paid for are not refunded by a later script failure.

The Web Code mode card shows the script, nested progress/status, duration, output, cost and a scrollable twelve-call preview plus omitted count. Unknown image/provider cost remains explicitly incomplete; known subtotals are counted once on the outer tool. Reconnection restores nested calls under that invocation, never as independent running tools. Dynamic tool/preset changes and reload retain child-agent controls; model-only controls remain unavailable inside scripts. Bare unowned `/mcp` opens the focused Settings section even during streaming, without stopping or queuing a prompt. If an extension owns `/mcp`, the command invokes that extension instead; Settings identifies the conflict.

**Discovery is not authorization.** Hidden/model-only controls and recursive code mode are not nested-callable. Every nested call rechecks current eligible tools, including queued calls and MCP read-only hints. MCP servers and trusted extensions still run with their real privileges; calls already made are not rolled back when a script fails. Use least privilege and protect the host independently.

### MCP Configuration

Open **Settings → MCP**, **MCP servers** section, or use the built-in Web `/mcp`, even without a selected project. **Details** opens one server’s redacted detail, Test report and optional sign-in panel. Settings restores its last focused section; explicit server choices are remembered separately for each canonical workspace and for the no-project view. This optional, bounded browser preference stores only workspace/scope/name metadata—not configuration, trust, reports or OAuth data. A saved entry that is missing, locked or ambiguous never falls back to a same-named entry in another scope: select a current row explicitly. Row actions select their server; an unambiguous successful addition or rename selects its canonical result. Workspace/trust replacement retires old panels and replies, and pending Test/sign-in requests exclude competing mutations.

**MCP servers** in Settings is a redacted configuration inventory with an explicit one-shot connection Test and local whole-entry edit, enable, disable, tool-exposure, remove and restore controls. The inventory itself never starts a connection; a separate per-session host connects eligible enabled servers immediately before an agent prompt. It reads the global `<data-directory>/mcp.json` (by default `~/.ai-harness/mcp.json`) and, only after an exact or inherited saved allow, `<workspace>/.ai-harness/mcp.json`. A fresh empty workspace's implicit safe status alone is not enough to open, test or ordinarily change a project file. Before approval, the panel reports only that the file exists; it does not read server names or values. An explicit refusal or unavailable trust store also keeps it locked.

Choose **Test** on any valid row, including a disabled entry, only when you intend to execute/contact that configured server. The browser sends its scope/name/current workspace, not its configuration; Core rereads the file and trust state, resolves that entry’s supported environment/header/command-backed values, then starts its stdio process or contacts its HTTP URL once. Requests, whole-test duration, capability pagination, output and closure are bounded, and the transport is closed on success, failure, timeout and server shutdown. The report identifies the server and working directory, counts tools/resources/templates/prompts, and lists bounded tool names, one-line descriptions, read-only **hints** and effective exposure. Configured and resolved secrets, sensitive target parts, stderr and errors are masked and bounded before reaching the browser. An authorization challenge reports **Authentication required** but does not start OAuth; use the separate **Sign in** action below. Test invokes no tool, persists no credential and does not make the server active for agents. A configuration edit clears its prior in-memory status.

Expand **Paste and preview a server** to inspect and optionally import a URL, direct command, supported client `mcp add` command, Cursor/VS Code/Visual Studio/Copilot install link, or JSON/JSONC. Paste the original text and choose **Preview**. The default **foreign** mode treats foreign `$...` and initial `!` values as literals and escapes them in the proposed shape; explicit variable forms in supported shell/client add commands remain references. Select **Treat resolved values as AiHarness syntax** only when the pasted text intentionally uses AiHarness `${VARIABLE}`, `$VARIABLE` or `!command` syntax. Changing text, mode or workspace discards an obsolete result.

Preview cards show only a masked target, structural fields, variable names, fixed notes and eligibility for **Global** and **Project**. They do not echo env/header/OAuth values, arguments, literal secrets, source excerpts or a reusable raw configuration. Choose **Configure global import** or **Configure project import** to open the completion dialog for one entry. Supply only the listed missing fields, optionally replace supported pasted secrets with host-variable names, and review every confirmation. A remaining literal secret can be stored globally only after explicit approval and is refused in project configuration; available host variables used by a remote header or OAuth secret require name-bound confirmation. If the selected project has no saved decision or trust-requiring resource and its bounded breadth check is safe, project scope instead asks you to confirm that you trust this fresh folder and want to create its first protected resource. Root/home/data folders, containers of another known or unapproved nested project, scan failures, explicit decisions and folders that changed since preview are not eligible. References to `AI_HARNESS_AUTH_TOKEN`, `AI_HARNESS_ADMIN_TOKEN` or `AI_HARNESS_MASTER_KEY` block every scope. References are accepted only in env values, header values and `oauth.clientSecret`. The preview reads only host environment **names**, never values, and performs no write, process, network, OAuth or credential-store operation. It accepts at most 256 KiB, 20 servers, 128 fields, 64 nesting levels and 256 shell words; shell operators, substitutions, multiple commands, `sh -c`, `cmd /c` and `pwsh -Command` are refused.

**Save atomically** resends the original paste, selected entry index, scope/name and bounded completion/confirmation choices. Core reparses that text instead of trusting a configuration built by the browser, then appends exactly one entry under the target revision and shared file lock. For the explicitly confirmed fresh-project case, Core rechecks folder identity, resources, nearest decisions and broad/nested reach under the trust lock, records an exact allow, rechecks after taking the MCP lock, then creates the first file. If writing fails it removes only the allow introduced by that transaction; even a rollback failure triggers authoritative inventory and workspace-trust reload rather than an optimistic browser update. Success clears the paste and adopts a fresh redacted inventory. Failure shows only a generic localized message, discards stale import controls and reloads canonical state. Copying or pasting a secret still places it in the browser textarea and request, so use the minimum needed and clear a cancelled paste yourself.

Choose **Edit** on a valid row to replace that one entry from a complete URL, command or configuration paste. The editor is fixed to the row’s scope and revision, uses the same redacted preview, field completion, reference restrictions and secret confirmations as import, then resends original text through Core. It never loads current env/header/OAuth values or other hidden literals into the form. Include every field you want to keep: omitted fields—including old secrets, activation and exposure metadata—are removed or return to defaults. You may rename the entry unless that name already exists in the same scope. **Replace atomically** preserves root keys, sibling servers, file style and permissions; an exact unchanged replacement does not rewrite the file. Cancel, success and failure restore keyboard focus, and any failure reloads canonical inventory before another edit.

The accepted JSON/JSONC root contains optional `"version": 1` and an `mcpServers` object. Comments and trailing commas are accepted. Entries use exactly one HTTP(S) `url` or non-empty `command`, with optional string `args`, `env`, `headers`, `cwd`, `description`, boolean `enabled`, `direct|codemode|deferred|hidden` `exposure`, optional `toolExposure` overrides keyed by exact remote tool name or `*` pattern, and supported OAuth metadata. For example:

```json
{
  "version": 1,
  "mcpServers": {
    "documentation": {
      "url": "https://docs.example.test/mcp",
      "headers": { "Authorization": "${DOCS_TOKEN}" },
      "exposure": "deferred"
    },
    "local-tools": {
      "command": "npx",
      "args": ["-y", "@example/mcp-server"],
      "env": { "MCP_TOKEN": "${MCP_TOKEN}" }
    }
  }
}
```

Inventory reads, paste previews, import writes and local actions never expand `$VARIABLE`, execute a `!command`, start a process, contact a URL, initialize OAuth or create credentials. An explicit **Test** resolves the selected fresh entry and connects once under its bounds; it never invokes tools or writes credentials. Explicit OAuth and the pre-prompt session host are separate execution paths. The browser otherwise receives env/header **names**, referenced variable names and command-backed field names, never their values. Executable paths and literal arguments are redacted; URL credentials, path, query and fragment are masked while the destination host remains visible for review. Hidden control characters are escaped, syntax errors never quote source, and global/project shadowing is explicit. **Configured** means that an entry passed file validation; a separate recent Test report or volatile session-runtime status may say **Connected**.

Use a row **Edit**, **Enable**/**Disable** control or **Enable all**/**Disable all** to change valid entries. One group action is one bounded file transaction, not a series of browser requests. A valid row’s **Tool exposure** selector writes exactly `direct`, `codemode`, `deferred` or `hidden`; this changes file metadata only and does not load tools, connect the server or imply an active runtime. **Remove** on a valid row opens a confirmation dialog; invalid entries remain read-only. After success, **Undo** is available for 60 seconds. The removed literal entry stays only in bounded server memory, while the browser receives a random one-use token. Project restoration checks saved trust again. Under authentication, listing needs user `workspace:read`; every action needs the administrator `configuration` capability.

**Hidden** tools are neither declared, discoverable nor nested-callable. A wholly hidden server is not started for agent prompts, unless a non-hidden per-tool override makes it eligible. `toolExposure` checks the original remote name first for an exact key, then uses the first matching pattern in object property order, then the server default (`direct` if omitted). Only `*` is special: it matches zero or more characters; matching is case-sensitive and other characters are literal. For example, `{"lookup":"direct","read_*":"deferred","*":"hidden"}` grants the exact `lookup`, defers `read_` names and hides the rest. Patterns never match the generated `mcp__server__tool` namespace. Configure patterns in the file, whole-entry **Edit**, or CLI `mcp exposure <server> deferred --tool 'read_*'`. Expand **Per-tool exposure overrides** after an explicit Test (or for existing overrides) to change an exact remote name or an existing pattern. Inherited tool values use the current server-owned Test report, not a browser pattern engine; selecting one tool writes only its exact override. Remove an override from the file or through whole-entry Edit to restore inheritance. Saving exposure invalidates the old Test/runtime report; run Test again if needed. In Web Chat, bare `/mcp` opens this Settings section locally without sending a provider prompt.

Every import, replacement or local action compares the opaque revision last returned to the panel. Core locks cooperating writers, rereads current bytes, refuses stale, malformed, linked or nonregular targets, and atomically replaces the file. Unknown keys remain, JSONC is normalized to JSON, indentation and LF/CRLF style are retained, and one final newline is written. Global writes use mode `0600`; an existing project mode is retained and a new project file uses `0644`. If a request times out, it may already have committed, so the panel reloads rather than claiming rollback.

Both files are capped at 1 MiB, 64 nesting levels and 200 servers; each import appends one selected entry, each edit replaces one valid entry, and group activation is capped at 100 unique names. Invalid entries and file problems remain visible through value-free diagnostics. CLI, RPC and Web agents share the persistent MCP host. Direct tools are declared before the prompt; indirect tools initially expose metadata only. Deferred matches become declared for the next model turn after discovery, while `codemode` tools remain script-only even after search. Read-only sessions retain only tools currently annotated `readOnlyHint: true`. An annotation, discovery, project approval and OAuth authentication are not a sandbox or per-call approval. MCP processes and remote tools run with their actual privileges; use least-privileged servers and credentials. Protect manually created project files with stricter OS permissions if they contain literal credentials; prefer environment references and treat Test as execution of trusted configuration.

#### MCP OAuth sign-in

CLI administration supports the same Core flow:

```bash
ai-harness mcp login documentation --no-open --timeout 120
ai-harness mcp logout documentation
ai-harness mcp exposure documentation hidden --tool search_docs
```

Login requires `AI_HARNESS_MASTER_KEY` and a trusted independent agent directory. It opens a browser by default; `--no-open` prints the authorization/callback addresses to stderr. Approve in the browser, or paste the full redirected address in an interactive terminal. `--timeout` accepts 1–300 seconds (default 300). Ctrl+C cancels and closes the listener; success exits 0, expiry/failure 1 and cancellation 130. `--scope global|project` selects the configuration; project scope still requires saved trust. Logout removes local credentials, not issuer-side tokens. Ordinary CLI/RPC prompts only reuse or refresh stored credentials and never start sign-in.

For an eligible HTTP server without its own `Authorization` header, choose **Sign in**, then **Open the authorization page**. The issuer uses discovery, a configured client or dynamic registration, and S256 PKCE. Return to Settings after approval: it polls a detached flow for up to five minutes. The callback listens only on the AiHarness host’s `127.0.0.1`; if your browser is on another machine or the callback cannot reach that host, paste the **full redirected address** into the panel. Keep its port, path, state and code unchanged; never paste an access token. **Cancel sign-in** closes the listener and stops the flow. The panel does not autofocus the paste field.

**Sign out** deletes local credentials and blocks stale refresh writes, closes matching local MCP sessions and cancels passive OAuth requests. It does not revoke a token at the issuer: use that issuer’s administration interface for remote revocation. Ordinary agent connections only reuse/refresh stored credentials; they never open a browser or start interactive registration. Renaming a server or changing its normalized URL selects a different credential identity. Disabled, changed or no-longer-trusted configurations cannot finish authorization.

Operators must provide a stable `AI_HARNESS_MASTER_KEY` and writable, private `<data-directory>/credentials.enc` storage (CLI uses the resolved agent directory). Without encrypted durable storage, sign-in/sign-out fails closed; do not put the master key or tokens in `mcp.json`. Existing configured OAuth `clientId`, environment-referenced `clientSecret` and `scopes` are supported. Authorization requires the administrator `configuration` capability. Tokens, refresh tokens, client secrets and PKCE verifiers stay server-side, never in browser storage, session files or status responses. Troubleshoot **Authentication required**, unavailable storage, refused redirects, configuration changes and verification failure using the fixed panel state; do not copy raw credentials into logs. Tests use a disposable real loopback issuer, not production credentials.

### Packages and Plugins

Configure a literal executable and prefix arguments with [`npmCommand`](./npm-command.md). Project-selected policy retains declaring-source trust even for a global installation; malformed policy never silently falls back. Server accepts no HTTP approval override, while explicit CLI approval stays process-local.

CLI and Web use one Core package service and the same `plugins.json`; source validation, inventory, trust, updates and persistence are not duplicated. The **Plugins and packages** section groups **Project** and **Global** packages, then separately inventories standalone extensions from `.ai-harness/extensions/` and data directory. Choose **Add plugin** from the list to open the installer. Returning to the list preserves the typed source and selected scope. Installation is always an explicit action; viewing or refreshing the catalog contacts no registry and modifies no files. Three strict source forms are accepted:

```text
npm:@scope/package@^2.0.0
git:https://github.com/organization/repo.git#branch-or-tag
/absolute/path/to/a-package-or-extension.js
```

A Git source must use HTTPS, without credentials, query string or custom port. Allowed hosts are `github.com`, `gitlab.com` and `bitbucket.org` by default; `AI_HARNESS_PLUGIN_GIT_HOSTS=git.example.com,github.com` replaces this list. A local path must exist in the active allowed root. The Web API requires an absolute path; the CLI also accepts `./` and `../` paths relative to its canonical startup directory. Installing, configuring, enabling, updating, or loading project-scoped packages requires explicit workspace approval or a CLI one-process `--approve` decision; disabling and removal remain available for safe cleanup.

The CLI exits before agent startup for package administration. `ai-harness package --help` lists every action; `install`, `remove`/`uninstall`, `update`, `list`, and `config` are direct aliases:

```bash
ai-harness package install npm:@scope/package@^2 --global
ai-harness package install ./workspace-package --project --approve
ai-harness package list --json
ai-harness package configure @scope/package --extensions='extensions/*.mjs,!extensions/unsafe.mjs' --themes=
ai-harness package check @scope/package
ai-harness package update @scope/package
ai-harness package disable @scope/package
ai-harness package reload
ai-harness package remove @scope/package
```

Resource configuration can only narrow extensions, skills, prompts and themes already declared by the package. Comma-separated globs accept `!glob` exclusions, while `+path` and `-path` are exact inclusion/exclusion; an empty value disables that kind and `--reset` restores manifest defaults.

npm and Git installations are copied to `~/.ai-harness/plugins/installed/` by staging then atomic rename. npm lifecycle scripts are disabled, Git clones are shallow and dev dependencies omitted. This reduces exposure during installation without making a third-party package trustworthy: always verify its source. An enabled executable extension runs as trusted Node code in the active CLI or server process, without a security sandbox. Removing a local source only removes its AiHarness configuration, never the original folder.

Each card shows version, status, source and counts of extensions, skills, prompts and themes. **Disable/Enable** keeps the package but removes or restores its resources; **Remove** asks confirmation. **Check** and **Check all** are the only actions that query npm or Git repository. An update is also voluntary, prepared outside active installation then replaced with rollback if state write or installation fails. Local sources are read directly and have no remote verification.

Each Project or Global group also has **Enable all** and **Disable all**. A group action sends one bounded request and performs at most one atomic package-state write, not one request per card. It changes only activation, preserving every package’s resource filters, and reports changed, unchanged, and refused rows. An unapproved project can still be disabled for safe cleanup but cannot be enabled. When executable extensions changed, a warning remains visible until **Reload resources** succeeds. Safe cleanup of an unapproved project conservatively shows the same warning without rereading its package files.

**Refresh catalogue** only reruns the bounded inventory. **Reload resources** first validates every active package, then publishes one atomic generation; on failure, the previous generation remains active. If a persisted conversation is open, its ID binds the reload to the same workspace. Skills and prompts from enabled packages become available in their catalogs, and `load_skill` can load authorized skills. Enabled executable extensions are then loaded as one managed generation: their commands, providers, tools, text panels, hooks and listeners replace the previous generation together, without retaining stale handlers. Switching to a workspace whose generation is invalid removes handlers from the old project.

The browser catalogue and CLI `--json` output contain sanitized metadata only: never a skill or prompt body, extension code, credentials, or command stdout/stderr. Discovery and loading are bounded, reject symlinks and modules larger than 5 MiB, and hide project resources when a workspace loses trust. State mutation is serialized across CLI/Server processes and uses owner-only atomic files. With authentication enabled, Web mutations, checks, updates and reloads require the admin `packages` capability.

### Web Extensions and Interactions

Global extensions from the data directory, extensions in `.ai-harness/extensions/` for an approved project, and active packages feed the `/` palette and conversation panels after **Reload resources** or `/reload`. Reload prepares the complete generation before publishing it; an error in the same workspace keeps the previous valid generation active and displays a diagnostic.

An extension can publish a text widget or notice, or request a `confirm`, `input`, `select`, `editor` or `custom` interaction. Custom forms remain declarative: text fields, selects, checkboxes and buttons, never arbitrary HTML or DOM access. Responses are structured and validated again by the server. An interaction requires an active run and can use the **attention** Push category when the tab is not visible.

#### Optional Form Loading and Keyboard Behavior

- The form's JavaScript and styles load on demand for the current request. While loading, a local nonmodal status leaves chat, the composer and **Stop** usable. **Close** and **Cancel** both send cancellation for that request; they do not merely hide it.
- A load failure shows a local error. Reopening does not retry the cached failed import. **Reload and retry** reloads the whole page, not just resources or session information. [WARNING] Copy unsent text first: it may be lost despite the bounded draft cache.
- Stop, completion or navigation retires the old presentation; late loading or response results cannot revive it. A still-pending server request may be presented in a new view. Form drafts are not durable dialogs, and aborting a browser request does not undo a response already accepted by the server.
- Once ready, the dialog contains keyboard navigation and normally accepts `Escape` to cancel. Deferred autofocus and focus return respect newer focus, including another active modal; returning to the composer is not unconditional. Compatible fields keep their draft during a same-ID, same-kind refresh; removed fields are dropped, while changed field types or unavailable selections reset.
- During IME composition, `Enter` does not submit and `Escape` does not cancel the form. On coarse-pointer screens, the dialog avoids unsolicited editable autofocus: select a field to edit manually. After manual editing, focus may return to the prior control or composer when that destination is still eligible.

Interactions are presented in server order, one head at a time, with a waiting count for the remaining queue. Resolving or cancelling the head advances to the next pending request; stopping the run cancels outstanding requests. Browser emulation is not physical-device or general accessibility certification.

![Declarative extension approval interaction, light theme](../../screenshots/06-extensions/interaction-confirm-light.png)

### Profiles and Child Agents

The **Child agents** category, **Sub-agents** section, enables or disables the integrated engine and sets the number of simultaneous children (1 to 16, four by default). Choose **Project workspace** to create an override for the current workspace or **Global defaults** to change the shared base. Built-in profiles are:

- **Explore**: read-only inspection, inherited context, background by default;
- **General purpose**: a general task using the parent tool policy;
- **Plan**: read-only analysis, high thinking and synchronous waiting by default.

A custom profile has a stable ID (generated when the field is empty), a name, description and instructions. Comma-separated lists restrict tools, skills and extensions; an empty list inherits everything allowed by the parent preset. Empty model and thinking values also inherit from the parent. You can limit turns, include or omit a context excerpt, choose background execution, and enable, edit, duplicate or delete a custom profile. A built-in profile can be edited and duplicated, but not deleted. Profile mutations require the admin `configuration` capability.

![Global and project child-agent profiles, light theme](../../screenshots/05-settings/subagent-profiles-light.png)

During an agent run, the model can call `spawn_subagent` with a profile ID, bounded task and optional `background` flag. The server requires an approved workspace, limits delegation to three child levels and passes at most 40 messages or 120,000 characters. Each child becomes a persisted session linked to its parent and respects its tool, skill and extension allowlists. A synchronous child returns its result directly to the parent; a background child continues after the parent conversation is completed or navigated away from.

The **Child agents** button in the conversation header shows run count, task, state, phase and progress. A badge marks a completed, failed or stopped run that needs attention. Opening the panel acknowledges the badge; **Open details** opens the child session, **Back to parent agent** returns to the parent, and **Stop child agent** cancels an active run. An internal notification remains in the status center when a run finishes. Child sessions survive a restart, but progress records for completed runs are retained only for the lifetime of the current server process.

The **Apply** button keeps a compatibility Bearer token in per-tab `sessionStorage`. When authentication is required, the login page instead exchanges that token for an opaque `HttpOnly` session cookie, so JavaScript cannot read the secret. Versioned preferences are stored in `localStorage`, never provider credentials. The retired transport preference is no longer read or written.

### PWA Installation and Offline Mode

The production bundle publishes an installable manifest. In a compatible browser, **Install app** adds AiHarness as a standalone application. The service worker caches only the shell and static resources; `/api` routes and conversation data are never placed in its cache.

Offline, the shell reports that server actions are unavailable. Agents that are already running continue on the server and resynchronize when the network returns. In chat, warnings and errors appear above routine notifications in a scrollable area below the toolbar, leaving the composer and Stop controls reachable. When a new bundle is ready, **Update now** activates it and reloads the tab. The first service worker installation does not reload the tab.

In preferences, **Web Push** asks for permission only when explicitly enabled. The **completion** and **attention** categories are independent from sound and local notifications. Clicking a notification opens the relevant conversation; a tag prevents duplicates, and the service worker displays nothing when a visible AiHarness client already handles the event. This also covers an iOS home-screen PWA.

The server generates its VAPID keys. With `AI_HARNESS_MASTER_KEY`, keys and subscriptions are encrypted in `push.enc`; without it they are volatile and the browser must subscribe again after rotation or restart. `AI_HARNESS_VAPID_SUBJECT` can set the VAPID contact, for example `mailto:admin@example.com`. Outside tests, only HTTPS endpoints resolving to public addresses are accepted.

The **About** section checks the latest published release in the background with a short timeout and a six-hour server cache. An available release is never installed automatically: its link and notes are shown as text. A failure remains unobtrusive in a collapsed diagnostic panel. For an isolated installation, disable the call with `AI_HARNESS_DISABLE_UPDATE_CHECK=1`; `AI_HARNESS_UPDATE_CHECK_URL` can target a GitHub Releases-compatible metadata endpoint.

### Interface Language

The interface is available in English and French. On the first visit, AiHarness selects the first compatible language declared by the browser and falls back to English. The 🌐 selector at the bottom of the navigation rail, next to **Settings**, changes language immediately. The choice is stored in `localStorage` under `ai-harness-locale`.

To add a language pack or modify interface text, see the [internationalization guide](../../contributors/en/i18n.md).

### Workspaces, Trust and Worktrees

Open **Files** in the sidebar for the workspace and Git checkout selectors, or use **Open another project…** below the conversation list to open the directory browser directly. The browser accepts an absolute path or `~`, supports navigation to the parent, and remembers recent projects. A listing shows at most 500 entries and tells you when to continue by entering a path. **New folder** opens a focused dialog that creates exactly one direct child, then navigates into the canonical folder; separators, traversal and paths outside configured roots are rejected. The `?cwd=` parameter makes a workspace shareable without creating a conversation.

On a locally opened, supported macOS, Windows or Linux server, the adjacent **Open workspace in file manager** button asks the host desktop to reveal the canonical workspace. It is intentionally absent for remote requests or unsupported hosts. The route is administrator-only, loopback-only and never invokes a shell.

Approval is deliberate: verify the displayed canonical path before confirming. Web and CLI use the same Core store: an allow or refusal may be exact or inherited from the nearest parent. A revocation through the Web API saves an exact refusal so an older parent allow cannot silently reactivate the project. An active allow enables project resources, tools, commands and writes. A path outside allowed roots or an escaping symlink is rejected.

On a phone, closing the navigation drawer hides Files if it was opened from the drawer. Reopening retains the file selection and query; an independently opened toolbar explorer is not dismissed by that action.

Above an empty draft, the project name opens the directory browser and the branch opens the Git checkout selector. Switching projects preserves each project's separate draft; switching checkouts from the draft moves it with its attachments and model controls. The checkout action remains in the composer controls when the draft header is hidden in a short window.

In a Git repository, the selector shows the branch and worktrees, including detached and unavailable entries. The adjacent **+** button creates a worktree from an existing or new branch. Removing a worktree requires confirmation. If Git detects local changes, AiHarness leaves it intact and asks for a separate force confirmation before retrying with the explicit force flag. Running agents stay bound to the cwd where they started. Switching immediately clears stale search and explorer results, unmounts PTY surfaces from the old cwd, then separately restores drafts, provider/models, skills, plugins, child-agent profiles, trust and tabs for the target workspace.

Useful server variables:

```bash
export AI_HARNESS_DEFAULT_CWD="$HOME/projects/my-project"
# Colon-separated on Unix and semicolon-separated on Windows.
export AI_HARNESS_ALLOWED_ROOTS="$HOME/projects:/srv/sources"
export AI_HARNESS_DATA_DIR="$HOME/.ai-harness"
```

### Conversations and Detached Agent

In the sidebar, **Organise navigation** lets you select conversation families to pin, archive or unarchive them, and rename or reorder project display entries. Archiving never deletes a session or stops an agent; the selected conversation and families with active work or attention remain visible. Choose **Archived** to see those families again, or **Recent** to browse the library by date. The **Conversation actions** button opens a menu beside the row on desktop and a sheet on phones. With the menu focused, `Tab` or `Escape` closes it and returns focus to the row’s action button. On phones, **Cancel** also dismisses the sheet without closing the navigation drawer or changing the selected conversation.

- **+** creates a workspace-bound local draft; it is persisted only on first send;
- draft text, images and settings survive internal navigation and a full reload within the bounded per-tab cache;
- sidebar search queries titles and content across authorized projects by default. Choose **This project** to narrow it. `Escape` in the input clears the query and restores the list without closing the field. Results show a snippet and open the exact target message;
- a conversation in another checkout opens in the current tab when the draft can be fully saved in the per-tab cache. Back restores the source; if the draft cannot be fully saved, the source stays open and the target opens in a new tab. **Insert into chat** also works from another authorized, trusted checkout. It adds a bounded preview and sends nothing until you press **Send**; both checkouts are checked again before the send;
- a project menu offers pin, rename, order, open in Files, archive and confirmed deletion. Group archive leaves the selected, pinned, unread and running families alone and supports **Undo**. The project deletion confirmation counts the exact saved conversations, including any branches and side chats in the batch; protected conversations stay in place;
- in docked **Files**, the search button reveals and focuses its field. Closing it restores the tree without removing the retained query or the selected file;
- the row menu offers direct **Pin**, **Archive**, **Mark as unread**, **Fork** and **Insert into chat**, alongside native rename, title, copy and delete actions. On phones, **More native actions** reveals title generation, family organisation and exact-entry copy. Letter shortcuts only act while the row menu is focused. Fork uses the saved conversation; Insert adds a checked quote without editing or sending the draft. Deletion remains confirmed. Nested branches trigger a second confirmation with the cascade count; dates, counters and run/unread/attention indicators stay bound to the correct workspace;
- opening the application root restores the last valid conversation for the workspace. **More conversation actions** contains the previous/next arrows and **Conversation map** when available. A deleted-session link shows a recoverable state instead of retrying forever;
- **Full history** opens a read-only transcript of the saved conversation in a new tab; it does not switch branches or change the current reading position. **Branches** still switches the active branch, and **Information** provides exact field copy, usage and JSON export. The context percentage is an estimate, not the sum of billed tokens. **Context** and **Tools** open read-only inspection. **Diagnostics** shows this view's conversation activity and browser network availability, not server-wide state. **Generate title** runs directly from the saved-chat toolbar;
- the family switcher opens the main or an existing family conversation and offers **New side chat** when the current workspace allows it. At 480 px or less, **More conversation actions** scrolls inside the strip and temporarily replaces the metrics and Files. **Stop** stays in the composer. Escape closes More first with Context open during a run; a second Escape stops the active turn without closing Context;
- long conversations start with the latest 80 messages. **Load earlier messages** adds a page without moving the read turn; above 120 messages only visible rows render while preserving the reading anchor. An explicit separator can fill an omitted range around a search result;
- **Conversation map** lists roles and previews for loaded entries, jumps to a selected turn, returns to recent messages and downloads full history without loading it into the browser;
- when reading older history, new messages do not move the viewport. **Back to bottom** shows their count. Position and visible anchor are stored per conversation/workspace and restored with virtualization and historical pages;
- the agent continues on the server if the tab navigates or disconnects; the UI reloads the snapshot and resumes missing events;
- the stop button identifies the active phase: model wait/response, tool, shell command or compaction. Cancellation propagates to the active provider or tool;
- a failure before the first delta can retry automatically without duplicating an assistant response. Attempt number, limit and latest error remain visible and survive snapshot reconnection.

![Session lifecycle and branches, light theme](../../screenshots/03-sessions/session-lifecycle-light.png)
![Session lifecycle and branches, dark theme](../../screenshots/03-sessions/session-lifecycle-dark.png)

The latest view is cached in per-tab `sessionStorage` for display before network reconciliation. Schema v2 migrates v1 snapshots, expires after 24 hours, and is bounded to 2 MiB, three remote sessions and three local drafts per workspace. It restores the active conversation or draft, text, settings, small attachments and provider/model selection; binary previews are evicted before text when the budget is reached. No API key is written there. The server remains authoritative and replaces a remote window when its revision changes. A separate scroll registry also expires after 24 hours, keeps at most 24 conversations per workspace and writes on a delay. Browser preferences use schema v4 with v1/v2/v3 migration; PTY tabs remain isolated by workspace, and every storage path has a safe fallback.

During a run, choose **Steer now** to influence the active turn or **Follow up** to send after its response, then choose **Queue**. While a queue request is pending, the editor stays available and any newer edit is kept if the request succeeds or is refused. Pending rows scroll above the editor; **Clear queues** stays accessible and does not stop the run. Selecting a queued row copies its text into the editor without removing the row. Prompts parked during manual compaction are listed separately from steering and follow-up.

The four controls below the composer set model, thinking level, tool preset and auto-compaction. Each list offers **Auto**, displays the inherited value and identifies its source: built-in, global, workspace/project, conversation or environment. Priority is `built-in < global < workspace < conversation < environment`. An explicit selection becomes a persisted conversation override; returning to **Auto** removes that override instead of copying the current value. An environment-enforced value is visible but locked. **Context** displays the effective system prompt and schemas of tools allowed by the active preset; it refreshes after a setting change or `/reload`.

Deployments can enforce top-priority values with `AI_HARNESS_DEFAULT_MODEL`, `AI_HARNESS_DEFAULT_THINKING` (`off`, `low`, `medium`, `high`, `xhigh`, `max`), `AI_HARNESS_DEFAULT_TOOL_PRESET` (`configured`, `chat-only`, `read-only`, `default`, `full`) and `AI_HARNESS_AUTO_COMPACTION` (`true`/`false`, `on`/`off`, `1`/`0` or `yes`/`no`).

### Composer, Commands and Compaction

The composer is multiline and auto-sizing. By default, `Enter` sends and `Shift+Enter` adds a line. **Settings → Appearance → Send key** can instead require `Ctrl+Enter` or `Cmd+Enter`, leaving plain `Enter` for a new line. The choice is persisted in browser preferences; neither active IME composition nor Safari's IME confirmation key submits. `↑`/`↓` recalls history when the input has one line.

To quote another conversation, type a standalone `#` at the end of a single-line draft in an idle main chat. Press `Tab` to search the picker, then `↓` to focus the first match, or tap a source. Preview the excerpt before choosing **Add quote**. You can attach up to three saved main conversations from the same trusted checkout. Quotes are bounded and omit tool results, private reasoning and inline image data. If a source changes, the send is refused and your draft is kept: remove the old quote and select the source again. Only an explicit attachment becomes model context and is saved with the sent message; pasted reference-like text stays as typed. Unsent quotes stay in the current browser app, not in its reload cache.

Type `/` at the beginning of the draft to search commands, prompts and skills, or `@` to fuzzy-search workspace files **and** directories. Use `↑`/`↓` to move, `Enter` or `Tab` to insert a result, and `Escape` to dismiss without sending. `@` replaces only the mention at the caret and quotes paths with spaces. It filters the local index first and searches the full checkout if that index was truncated. For a supported extension command, **Complete argument** requests a single insertion at the caret without executing the command.

Built-in Web commands:

| Input | Effect |
|---|---|
| `/compact [instruction]` | summarizes old context and shows before/after tokens |
| `/auto-compact [auto\|on\|off]` | queries or changes conversation auto-compaction policy |
| `/clone` | creates an independent copy |
| `/copy` | copies last assistant response |
| `/name <title>` | renames the conversation |
| `/reload` | reloads session information |
| `/stats` | opens info panel |
| `!command` | executes in workspace and includes output in model context |
| `!!command` | executes, persists output but excludes it from model context |

![Context and usage information panel, light theme](../../screenshots/02-chat/context-usage-light.png)

Shell commands show progressive output, status code and can be cancelled. They remain distinct from PTY terminal: `!` and `!!` produce a session result for context, while the terminal is interactive and does not automatically send its output to the model.

![Agent controls and effective settings, light theme](../../screenshots/02-chat/agent-controls-light.png)

**/compact** accepts free instructions, shows before/after tokens and number saved. Auto-compaction applies effective policy when context budget requires it; selector or `/auto-compact auto|on|off` lets you restore inheritance, enable or disable for the conversation. Manual or automatic compaction displays its state and can be cancelled from phase button while provider works: stop signal reaches summary generation and no partial summary is applied. On success, canonical context and visible history reload together so replaced messages do not reappear in replaced-by-summary.

Successes, warnings, provider/scope/extension errors and progressions appear in a global status center: its messages survive navigation, expiration suspends on hover or focus, each message can be closed with keyboard.

### Global Palette and Shortcuts

**Ctrl+K** (Cmd+K on macOS) opens a global palette that searches commands, sessions, settings and workspace files. Use Up/Down, Enter and Escape to browse it. Focus remains trapped in the palette while open, then returns to previous control.

Default shortcuts:

| Action | Windows/Linux | macOS |
|---|---|---|
| New conversation | Ctrl+Shift+O | Cmd+Shift+O |
| Composer focus | Ctrl+L | Cmd+L |
| Toggle sidebar | Ctrl+Shift+S | Cmd+Shift+S |
| Toggle explorer | Ctrl+Shift+F | Cmd+Shift+F |
| Toggle terminal | Ctrl+Shift+T | Cmd+Shift+T |
| Open settings | Ctrl+, | Cmd+, |

Global shortcuts do not capture ordinary input in an editable field. Their configuration and panel visibility are validated then stored in browser preferences.

### Editing and Copying History

**Edit from here** loads a saved user message and its inline images into the composer without changing history. **Cancel history edit** restores your previous draft and attachments. **Send** goes back to just before that message and sends your edit in the same conversation, without changing its URL. The old branch remains available under **Branches → Conversation history**. If the branch change fails, the edit stays staged; if only sending fails, your unsent draft stays at the new branch point. **New chat from here** can copy a saved user message while its source agent continues. Unwritten streamed messages and running shell-command sources cannot be copied; switching the active branch of a running session remains blocked.

### Live Reasoning

The composer's **Thinking level** can be changed while the agent runs. The saved choice applies to the next model request, including tool continuations and queued follow-ups; the request already streaming is unchanged. Choose **Auto** to restore inherited settings. This neither stops the agent nor changes its model; environment-imposed settings remain authoritative.

### Images and Message Rendering

Add up to eight images via the image-icon button, paste or drag-and-drop. Browser attempts to reduce oversized images; total size is limited. A warning appears if chosen provider does not announce multimodal support. Image blocks persist with message and send natively to OpenAI/Azure, Anthropic and Gemini/Vertex.

Responses support titles with anchors, lists, tables, quotes, links, colored and copyable code, KaTeX math, reasoning and tool details. Their footer shows timestamp, model, available tokens/cost and a copy button with visual confirmation; files produced by tools are buttons that open viewer directly. Mermaid blocks load on demand and have sanitized SVG preview, source, accessible zoom and download; unsupported syntax produces local error without injecting active content. Raw HTML remains non-executable, KaTeX outputs are sanitized with trust mode disabled and external links use isolated opening.

In a Web conversation, a `plantuml` or `puml` code block has a **Render PlantUML locally** button. The preview is a PNG generated by your AiHarness server without network access. The source remains readable and copyable, including if the renderer is unavailable or rejects the diagram. External includes and preprocessor directives are not supported.

Each tool turn groups into **Process** then **Response**. Process exposes name, arguments, progress, result or error, duration, provider/model, tokens and cost. ANSI sequences render without active HTML. Long output remains bounded in preview and model context; **Show complete output** explicitly loads full version, which can then be copied or downloaded.

Pasting preserves the original plain-text lines and spacing; safe named HTTP(S)/file links may be retained as Markdown. Optional HTML link metadata is parsed inertly and bounded: unsupported or oversized metadata falls back to unchanged plaintext without fetching resources. Newline keys continue bullets, numbered/CJK lists and unchecked tasks; an empty item ends the list. Sending and IME confirmation never continue lists.

User messages preserve soft line breaks; assistant replies and file previews use ordinary Markdown wrapping. Prices stay text while real formulas render. CJK punctuation ends automatic links without breaking CJK paths, and raw HTML stays inert. Conversation-map previews and accessible names share these parsing rules and contain no interactive nested links.

When **selection actions** option is active, selecting text in conversation opens an accessible bar allowing you to quote it in current composer or create a new pre-filled draft. Quotation preserves line breaks and focus returns to composer without sending message.

### Explorer, Git and Files

Above 640 px, the navigation rail can stay docked. It stacks the explorer below conversations by default. **Tabbed navigation** switches the rail to a dedicated Conversations or Files view; toggle it again to return to the stack. The explorer’s **Files** and **Changes** tabs browse the workspace and Git. Above 959 px, opening a file shows a separate reader to the right of chat; on a tablet the reader overlays the chat without removing the explorer.

These surfaces offer:

- lazily loaded tree, optional hidden files, index search and M/A/D/U Git badges;
- Git changes grouped by folder, with add/delete totals and direct diff opening;
- a resizable or fullscreen **Source / Preview / Diff** reader with up to eight tabs. Its toolbar groups the view modes, metadata and file actions. Focus a shortened path to read or select it in full. **Wrap long lines** switches Source or a text diff between wrapped and horizontal scrolling without changing the file. The pencil opens **Edit** for supported source files; **Save** and **Cancel** stay beside the editor;
- sanitized Markdown preview with frontmatter and anchors, plus images, audio and video files;
- followed, indexed, untracked, deleted or binary diffs, refreshed when open file changes;
- cancellable multiple upload with per-file network progress, detailed error and explicit collision strategy: reject, rename or overwrite;
- **@** button that inserts selected relative path directly into composer, auto-quoting if it contains spaces.

A Markdown `file:src/app.ts#L20` link or recognized path in tool output opens viewer at targeted line. All these operations are resolved and canonicalized by server inside approved workspace. Upload is bounded in count and size; overwrite only occurs if that strategy was selected.

![Workspace explorer and Markdown preview, light theme](../../screenshots/04-files-git/workspace-files-light.png)

### Workspace Terminal

The terminal-icon button near the composer (**Open workspace terminal**) or shortcut Ctrl+Shift+T loads then opens a real PTY terminal in approved cwd; xterm does not download before first request. The terminal opens in the resizable right pane, alongside file and conversation tabs. **Move terminal to lower dock** shows the same terminal below the conversation without restarting it; **Move terminal to right pane** brings it back. Each terminal has its own shell. **+** creates another terminal. **Hide terminal** leaves it running; closing a running terminal asks for confirmation before stopping it.

The terminal fits rows and columns to the usable panel area. On touch devices in portrait, the extra keys are disabled until the terminal is connected. A disconnect or exit is shown in the panel; an expired terminal is not silently replaced. Ctrl+Shift+C copies the terminal selection and Ctrl+Shift+V pastes from the clipboard when the browser allows it. Tabs and active terminal are remembered in `sessionStorage` by workspace for current browser tab. After reload or network cut, client resumes ANSI journal at last offset; explicitly signals if oldest part evicted from bounded journal.

Server limits PTY count, input size and dimensions. Creation, input, resize and close demand terminal capability plus approved canonical workspace. Initial environment built by whitelist and does not inherit server auth tokens nor provider keys. PTY output passes through a per-terminal stateful credential redactor before replay storage, subscribers or SSE, including secrets split across chunks. All active PTYs stop with the server. A terminal can still execute commands with server system user rights: only give terminal capability to trusted administrators.

### Mobile and Tablet Screens

At 640 px or narrower, the navigation drawer switches between Conversations and Files. The toolbar also offers direct access to the explorer. On touch phones, **Back to files** returns from the full-screen reader to the selected file in the explorer. Tap outside the navigation drawer or press `Escape` to dismiss it. Secondary actions move into the compact toolbar; extension forms preserve IME composition as described above. Above 640 px the rail can stay docked, with the file reader opening over the conversation below 960 px. In short landscape and while the mobile keyboard is open, compact attachment previews leave room for the draft, Send or Stop, and Back to bottom.

Sessions load from server at startup. Multiple tabs see same server storage after reload; appearance preferences synchronized via browser events.

![Workspace explorer shown as a tablet drawer, light theme](../../screenshots/07-mobile/workspace-drawer-tablet-light.png)

### Accessibility

Palettes, dialogs, zooms and mobile drawers provide focus containment and Escape handling. Extension-form focus return and IME exceptions follow the rules above; this is not general accessibility certification. Conversation and error zones use non-blocking ARIA announcements, controls have accessible labels and active states do not rely solely on color. AiHarness respects `prefers-reduced-motion` and system forced colors.

![Keyboard focus in the command palette, light theme](../../screenshots/08-accessibility/command-palette-focus-light.png)

### Post-Build Execution Without Global Link

After `npm run build`, the same launcher remains directly accessible:

```bash
node packages/server/dist/web-cli.js --no-open
```

The `packages/web/dist/` bundle is served automatically with API. No second HTTP server needed. For public production, still place `ai-harness-web` behind an HTTPS reverse proxy.

## Sessions and Files

By default, CLI and server use:

| Data | Location |
|---|---|
| JSONL sessions | `~/.ai-harness/sessions/<id>.jsonl` |
| CLI exports | Active trusted workspace; explicit standalone destination required |
| Encrypted Web credentials | `~/.ai-harness/credentials.enc` |
| Non-secret config by scope | `~/.ai-harness/config.json` |
| Custom providers/models | `~/.ai-harness/providers.json` |
| Custom provider secrets (if master key) | `~/.ai-harness/provider-secrets.enc` |
| Usage and cost metrics | `~/.ai-harness/usage-metrics.json` |
| Web Push subscriptions/private key (if master key) | `~/.ai-harness/push.enc` |
| Operator-managed MCP configuration (may contain secrets) | `~/.ai-harness/mcp.json` |
| Packages/plugins state | `~/.ai-harness/plugins.json` |
| Managed npm/Git packages | `~/.ai-harness/plugins/installed/` |
| Project trust decisions (exact/inherited allows and refusals) | `~/.ai-harness/trust.json` |
| User extensions | `~/.ai-harness/extensions/` |
| User skills | `~/.ai-harness/skills/` |
| User prompts | `~/.ai-harness/prompts/` |

CLI and Web share sessions when running with same user and home directory. Backup `~/.ai-harness/` to preserve conversations.

The CLI `--no-session` mode disables reads and writes. For a container, mount a private volume on effective user's `.ai-harness` folder; see [containerization.md](./containerization.md).

## Security

### Protecting Web API

Set an authentication token before starting the server:

```bash
export AI_HARNESS_AUTH_TOKEN="$(openssl rand -hex 32)"
```

All `/api` routes then require authentication. With no distinct admin token, this token also has admin capabilities. The browser displays a login page and receives, after validation, an opaque `HttpOnly`, `SameSite=Strict` session cookie that expires after eight hours by default. API clients can continue sending `Authorization: Bearer <token>`.

A separate admin token can protect credential changes:

```bash
export AI_HARNESS_AUTH_TOKEN='user-token'
export AI_HARNESS_ADMIN_TOKEN='admin-token'
```

User token allows chat, sessions and reads; admin role required for trust/worktrees, upload, terminal, configuration, credentials and packages/plugins administration. To persist encrypted Web keys between restarts:

```bash
export AI_HARNESS_MASTER_KEY="$(openssl rand -hex 32)"
```

Without `AI_HARNESS_MASTER_KEY`, Settings refuses built-in key, provider OAuth and custom-provider secret mutations before activation; it does not report success for a volatile credential. Environment/command credentials remain process-local alternatives, while Push subscriptions stay volatile until restart. Encrypted files are never served to the browser; changing the master key makes old credential content unreadable and triggers secure Push data rotation.

For `/share` links, configure correct public URL:

```bash
export AI_HARNESS_PUBLIC_URL='https://ai.example.com'
```

### Network Listening

Server listens only on `127.0.0.1` by default. For explicit network listening:

```bash
ai-harness-web --hostname 0.0.0.0 --port 3080 --no-open
```

Server now refuses non-loopback address without `AI_HARNESS_AUTH_TOKEN` or `AI_HARNESS_ADMIN_TOKEN` (except explicit dangerous override `AI_HARNESS_ALLOW_INSECURE_REMOTE=1`). Place behind HTTPS reverse proxy, keep correct origin/host and also apply rate limiting at proxy. To allow additional origins:

```bash
export AI_HARNESS_ALLOWED_ORIGINS='https://ai.example.com,https://admin.example.com'
```

HTTP requests, including attempts to access retired chat/upgrade paths, refuse unauthorized origins. Web session duration adjustable between five minutes and seven days with `AI_HARNESS_WEB_SESSION_TTL_MS`.

## Troubleshooting

### Web shows HTTP error or does not create session

- verify `ai-harness-web` runs on chosen port;
- open `http://127.0.0.1:3080/health` with defaults;
- from sources, use `npm run web` to start API and Vite together;
- if API protected, apply correct token in Settings.

### "Workspace not approved" or PROJECT_TRUST_REQUIRED

Open the workspace selector, verify the path, then click the usage action and confirm approval. In CLI, use `/trust status`, then `/trust allow` and `/reload`, or restart once with `--approve`; `/trust list` helps locate an inherited refusal. If the path is rejected before this step, add its canonical root to `AI_HARNESS_ALLOWED_ROOTS` and restart the server. Do not bypass this check for an unknown repository.

### "Provider not configured"

- export variables before starting process;
- restart CLI or server after modification;
- in CLI, run `/provider` then `/provider <name>`;
- in Web, verify active provider in Settings.

### Local provider does not respond

```bash
curl http://127.0.0.1:11434/v1/models
```

Adapt `LOCAL_BASE_URL`, verify `LOCAL_MODEL` name and ensure model is loaded. In container, localhost refers to container itself: use service DNS name or host.docker.internal depending on environment.

### Fullscreen does not work

Use:

```bash
npm run dev --workspace @ai-harness/cli -- --regular
```

CLI automatically falls back to classic mode when stdin/stdout are not TTY-compatible.

### Clipboard unavailable

On Linux, install wl-copy, xclip or xsel. CLI otherwise tries OSC 52 then displays content if no method available.

### Reset local configuration

Stop AiHarness and backup before deletion:

```bash
mv ~/.ai-harness ~/.ai-harness.backup
```

New folder created at next startup.
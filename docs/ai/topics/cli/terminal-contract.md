# Native terminal editor and settings contract

> **Navigation:** See [`project-map.md`](../../project-map.md) for ownership and Docker validation.

## Overview and owners

This is AiHarness's terminal contract. `packages/cli/src/index.ts` composes both hosts; Core still owns prompts, tools, queues, trust and persistence. Print/JSON/RPC do not enable terminal paste or load keybindings. CLI-04 installation/update remains separate.

Owned `context.hostControl` now uses each host's existing model/queue/journal pipeline, not a terminal component or raw controller. Regular/fullscreen commands can send real idle/custom context or stop their exact current conversation; print/JSON gain only scoped model-tool effects and keep slash prompts literal. Accepted idle work survives command retirement, pending admission does not. Custom messages remain distinct from users/system renderers and cannot become restored user drafts on stop. Fresh trust/canonical scope, reload/navigation/deletion/interrupt withdrawal, real model-tool stop/settlement and subsequent host reuse have separate emitted/installed proofs. See the [native binding](../extensions/host-control.md#native-cli-binding); RPC's independent controller has its [own boundary](../extensions/host-control.md#native-rpc-binding).

Operator shell interception is separate from terminal input dispatch: native `before:shell` uses the existing Main/Web shell engine and RPC's existing workspace-tool pipeline (`executeOperatorShell`). RPC retains `before:tool`, correlation, redacted bounded chunks, full-output retention and command persistence; tool patches cannot replace operator session/cwd/trust/sink/exclusion. A captured admission lifetime withdraws pending hooks on EOF/navigation, not accepted process work. This grants no print/JSON shell dispatcher or model-tool origin marker. Audit §§66–67 records distinct emitted/installed/browser evidence.

| Owner | Responsibility |
|---|---|
| `packages/cli/src/tui/editor-state.ts` | Owned UTF-16 draft/caret, grapheme operations, whitespace-word edits, bounded undo/redo and modal history separation |
| `packages/cli/src/tui/fullscreen-{input,ui}.ts` | Raw decoder, 100-entry history, exact draft recall, three-logical-row editor viewport, transcript/footer, resize and alternate-screen cleanup |
| `packages/cli/src/index.ts` regular host | Readline decoding/output, exact application history and shared editor dispatch; no private Node methods |
| `packages/cli/src/utils/keypress-gate.ts` | Bracketed-paste byte framing before theme filtering/keypress dispatch; complete owned configuration dispatch |
| `packages/cli/src/utils/{terminal-actions,hotkey-view}.ts` | 29 named actions and passive filter/pages; callbacks belong to hosts |
| `packages/cli/src/tui/terminal-settings.ts` | Accepted-but-unsupported storage-field inventory, fixed value-free notices and `/settings` projection |
| `packages/cli/src/tui/{session-selector,terminal-interactions,terminal-escape}.ts` | Focused tree/fork browsing, modal draft suspension and physical Escape disambiguation |

## Capability matrix

| Capability | Regular | Fullscreen | Boundary |
|---|---|---|---|
| Multiline draft | Shared buffer, readline redraw | Up to three logical rows around caret | Alt+J inserts LF; Enter submits the entire draft. `/edit` + `/send` remains available |
| Cursor/deletion | Shared grapheme boundaries | Same | ICU graphemes, not UTF-16 code-unit deletion; Home/End are logical-line-relative |
| Word edit / undo | Shared model | Same | Whitespace-delimited words, not language syntax; at most 100 snapshots and 1 MiB UTF-16 storage per undo/redo stack. Submission resets undo |
| History | Exact application buffer | Exact application buffer | Last 100 distinct nonblank submissions; compare trimmed text and move the newest exact draft to the front of recall. Down after recall restores the unsent draft. Passive view queries are excluded |
| Committed Unicode / IME text | UTF-8 terminal input | Same | Combining marks, astral/ZWJ emoji and CJK are accepted. The OS/terminal owns IME preedit/candidate/Enter behavior; no physical IME certification |
| Paste | Bounded inert bracketed paste | Same | CSI 200~/201~; 65,536 UTF-8 bytes. CRLF/CR normalize to LF, tabs to spaces; controls/OSC/CSI/bidi are removed. Overflow discards the **whole** paste with a fixed error |
| Unfinished / unbracketed paste | Unfinished framed data discarded on retirement | Same | Partial markers are retained across chunks; outside-paste Escape has a bounded decoder delay. Unbracketed bytes remain ordinary typing and may submit lines |
| Resize / streaming | Readline redraw and ordinary scrollback | Recomputed bounded frame/caret viewport | Conventional narrow-ambiguous cell widths, not a font/emulator guarantee; very short frames omit chrome |
| Interrupt / restoration | Escape/Ctrl+C and queue restoration | Same | Running `!` and `!!` commands show the reserved Ctrl+C interrupt in the regular command header or fullscreen status, not in command output. Preserve Core cancellation/settlement. Ctrl+D exits only when empty; raw mode, paste mode and alternate screen are restored on owned exit |
| Completion / external editor | Slash/option completion, [Git file mentions](#git-file-mentions), configured editor | Same | No shell or IDE completion engine. External editor handoff temporarily disables paste mode |
| Session navigation | `/tree` and idle double Escape | Same | Browses the active session's durable entry tree; Tab/Shift+Tab or Ctrl+O/Shift+Ctrl+O cycle filters, type to search, arrows/Page Up/Down move, Enter selects, Escape cancels. User/visible custom selection recalls a draft and selects the parent; other entries remain exact. A fork uses active-path user entries only and creates a separate journal |
| Plugin dialogs | Bounded confirm/select/input/editor | Same in host view | Real TTY `requestInteraction`; arrows/Enter and No default for confirm/select. Input: Enter accepts; editor: Enter newline, Ctrl+S accepts, optional output prefill. Escape cancel/Ctrl+C stop/Ctrl+D exit. Conversation draft/caret/undo restored; text paste is inert, confirm/select ignore it. Text drafts ≤16,384 UTF-8 bytes; custom forms unsupported |
| Native executable components | Focused `requestTerminalComponent` on real TTY | Same shared FIFO | Native factory/render/input/result/disposal; owner/operation/hook withdrawal, dimensions/resize and isolated conversation draft. Filtered SGR frames ≤16,384 UTF-8 bytes; existing dialog/aggregate/queue ceilings shared. Ordinary keys and framed inert paste go to the component; Escape cancel/Ctrl+C stop/Ctrl+D exit. No Pi imports or browser code |
| Selection / mouse / clipboard | Terminal-native selection; explicit `/copy` | SGR pointer events, wheel and draggable scrollbars, transcript drag/double/triple click, copy-on-select or `Ctrl+X` | Selection uses visible transcript rows, never the editor or an overlay. Existing platform clipboard tools or terminal OSC 52; Wayland `wl-copy` receives `-t text/plain` so source code remains pasteable text. Passthrough/support depends on the emulator. |
| Links / images / overlays | Host-owned OSC 8 for complete HTTP(S) Markdown destinations; recent tool-result Kitty/iTerm2 raster | Complete links in transcript rows, plus one latest fully visible scoped raster; native overlays remain separate | Unknown/disabled/blocked terminals keep text. No provider- or extension-supplied escape authority, URL fetch or arbitrary graphics/overlay API. [WSL clipboard import](#wsl-terminal) is a separate editor operation. |
| Terminal keyboard protocols | Legacy readline, enhanced Kitty/CSI-u or xterm `modifyOtherKeys` | Same decoder in native ANSI alternate screen | Physical TTY only. Kitty push flags 7 with DA sentinel, confirmed xterm fallback or 150 ms legacy settlement, bounded framed keys with releases suppressed, cleanup at editor handoff/exit. No IME or universal emulator qualification |

The Linux Docker PTYs use `TERM=xterm-256color`; Unicode is injected as actual UTF-8 bytes, with synthetic keyboard replies and direct-terminal graphics capability hints. This is not side-by-side upstream, emulator pixel verification, physical keyboard, Safari, Windows, macOS or arbitrary emulator acceptance. See the associated tests below for executable scenarios.

Terminal graphics project only the first image of a successful visible tool result: one bounded Core worker re-encodes a byte-backed PNG/JPEG/GIF/WebP as a metadata-free PNG (4 MiB encoded input, 8 million input pixels, 480×480 maximum dimensions, 256 KiB base64 output, three seconds). Kitty uses direct chunks and deletion by its own positive signed 32-bit ID for Konsole compatibility; iTerm graphics use native inline OSC 1337 with cell geometry. The fullscreen view keeps one scoped preview, avoids resending it on an unchanged placement, retires it on withdrawal and leaves a text marker for exit/copy. Images are not stored anew, included in transcript export, decoded from URLs, or made available to machine output. This does not alter model image preparation.

## Git file mentions

`src/tui/file-completion.ts` and Main provide local `@` suggestions in both physical conversation editors. Use Up/Down to select, Escape to dismiss, Tab or Enter to insert, including a quoted path for spaces. While the menu owns a selection, follow-up also accepts it instead of sending. Insertion is an undoable draft edit, **not** startup `@file` ingestion. Only a separate submission can send the path. Command/shell drafts and other owners' registered completions retain their own paths.

[IMPORTANT] Typing `@` at a token boundary can run the installed Git after 20 ms, even offline. Require fresh project resource trust and canonical workspace identity; a scope that merely needs no resource prompt is insufficient. Use only a checkout with a real `.git` directory at the root. The fixed `git ls-files` arguments enumerate cached and non-ignored untracked names; the query remains local. No `fd` download, shell, unrestricted walk on failure, or file content read for insertion. Reject linked components, non-regular or multiply linked targets, unsafe names and recognized secrets. Recheck trust, editor revision, caret and target before inserting.

Bound Git to two seconds and 2 MiB. Rank at most 20,000 names by case-insensitive substring position and length; inspect at most 100 candidates for 20 suggestions. `autocompleteMaxVisible` and terminal geometry constrain the visible window. The regular prompt places the selected name first. Tab can request an immediate lookup and complete a single match. See `tests/functional-parity/file-completion-probe.ts` for emitted and installed PTY controls.

## WSL terminal

On interactive Linux TTYs, `utils/wsl-terminal.ts` recognizes `WSL_DISTRO_NAME`, `WSL_INTEROP`, `WSLENV` or Microsoft/WSL in `/proc/version`. Containers can share this kernel without Windows interop. Both hosts keep Ctrl+Q follow-up and Ctrl+Z undo. WSL adds Alt+Q dequeue and uses Alt+Z for **undo**, not redo. Bind `editor.redo` explicitly to restore it. Configured bindings take priority over defaults.

[WARNING] Alt+V and Ctrl+V in a focused WSL conversation editor can launch clipboard readers in a trusted workspace. These are two physical bindings, not a configurable paste action. No automatic import on startup or implicit submission. The host checks trust and the captured session, draft revision, cursor and focus again before insertion. A subsequent key cancels pending paste. Do not treat this as a provider image attachment, an extension paste transform or permission to paste into a login dialog.

- `wl-paste` lists types first. If unavailable, try X11 `xclip`. Prefer a supported image; otherwise check Windows via a fixed `powershell.exe` script. Use advertised Linux text before Windows text. No shell expansion, helper-supplied file path or Windows write target. Each command runs from `/` with selected environment fields and a three-second timeout.
- Text is terminal-filtered UTF-8. Reject recognized credentials and drafts exceeding 65,536 bytes. For an image, validate PNG/JPEG/WebP/GIF bytes in the bounded Core preview worker. Save original bytes in a private random `/tmp/ai-harness-clipboard-*` file and insert only its path. At most 16 files, each below 3 MiB; best-effort cleanup at process exit. Abrupt termination may leave private files, and a submitted path may not exist after restart.
- On `/mnt/<drive>` mounts, poll only the trusted workspace root's private regular `.git/HEAD` at one-second intervals. No Git executable, worktree pointer traversal, parent search or journal update. Regular status prints at prompt boundaries; fullscreen redraws after changes. Detached HEAD displays `detached`.

## Terminal loss

[WARNING] Only the interactive TTY host treats `EIO`, `EPIPE`, `ENOTCONN` or `ENOTTY` emitted by a TTY standard stream as terminal loss. `cli/lifecycle.ts` silences terminal writes and starts one five-second timer. Main cancels the active run and shell and joins its usual shutdown, including admitted saves. Exit 129 follows settlement or the timer, whichever comes first. The deadline can interrupt a save or extension teardown. A shutdown already in progress is bounded, not restarted. `/quit`, `SIGTERM`, `SIGHUP` and Windows `SIGBREAK` alone do not start that timer. Never infer terminal loss from an unrelated exception or a machine-output pipe.

Fresh loss can create a private, empty `.terminal-lost` in the trusted agent directory. The next interactive start consumes the marker once and displays fixed guidance if at most seven days old. No session data, raw error, stack, crash history or `/bug` attachment. Storage is best effort. Print, JSON and RPC do not consume it.

## Program resume and dialog status

On local direct Unix TTYs, a supporting terminal can supply `OSC7577_TOKEN` for OSC 7577. Main removes it before dispatching commands or loading extensions, including when reporting is disabled. `AI_HARNESS_PROGRAM_RESUME=0` disables publication. The terminal, not AiHarness, decides whether the advertised command is trusted and when to run it. No shell is used to construct the advertised argv.

AiHarness advertises the exact persisted, nonempty same-checkout journal via an absolute `--session` path and the active `--agent-dir`. It retains an explicit `--session-dir` or `AI_HARNESS_SESSIONS_DIR` as an absolute destination for new journals. A directory resolved from agent/project settings is not promoted to a startup override: the next process re-evaluates trust and configuration. Native tool allow/exclude and no-tool switches, resource discovery restrictions/selections, offline startup, `--no-approve` and model/scope selections are retained. No invocation credential, prompt, contributed option, positive process-only trust override or arbitrary environment is replayed. Overrides outside the supported subset (including other nonempty `AI_HARNESS_*` overrides or injected Node options), a different checkout, an unavailable journal and an oversized or non-round-trippable frame leave no advertised command. The new session's first durable message can publish it; switching to an empty session or quitting clears it. Terminal `SIGTERM` keeps the last command for restart. Without publication, ordinary CLI and its existing manual exit display still work.

Set `AI_HARNESS_PROGRAM_STATUS=1` to emit the separate OSC 7501 root dialog state, without negotiation or any title or private text. Native dialogs report `permission`, `question` or `auth` while owning input. The project trust prompt reports `permission` before the editor starts and clears it when the prompt closes. A preselected trust decision does not emit this transition. Extension `requestInteraction` may set `blockedKind`; confirmations default to `permission` and other declarative dialogs to `question`. Host credential input stays `auth`. Idle and exit clear the blocked state. This subset does not report runs or emulate a terminal; remote/multiplexed, dumb and machine-output modes emit neither protocol.

## Named action map

All entries below have callbacks in **both** hosts. Default chords remain independently configurable except driver-owned safety keys. A configured chord overrides matching defaults, not every binding for an action. Native fall-through is deliberate only with `preventDefault:false`. Unknown action names are inert.

| Action(s) | Default(s) / actual effect |
|---|---|
| `app.interrupt`, `app.exit`, `app.escape` | Ctrl+C, Ctrl+D, Escape; reserved cancellation/empty exit/modal close |
| `app.help`, `app.hotkeys` | Alt+H or Ctrl+Slash; F1 or Alt+K; real help or passive view |
| `terminal.clear` | Ctrl+L; refresh without changing draft |
| `input.submit`, `input.followUp` | Enter; Alt+Enter or Ctrl+Q; Core steering/follow-up |
| `input.newline`, `input.dequeue`, `input.externalEditor` | Alt+J; Alt+Up; Ctrl+G; insert LF, restore queue, trusted editor |
| `transcript.up`, `transcript.down` | PageUp; PageDown or Alt+Down; actual bounded transcript preview/viewport |
| `editor.left`, `editor.right`, `editor.home`, `editor.end` | Left/Right, Home or Ctrl+A, End or Ctrl+E; grapheme/logical-line caret |
| `editor.wordLeft`, `editor.wordRight` | Ctrl+Left or Alt+B; Ctrl+Right or Alt+F; whitespace-word caret |
| `editor.deleteWordLeft`, `editor.deleteWordRight` | Alt+Backspace; Alt+D; delete whitespace word |
| `editor.undo`, `editor.redo` | Ctrl+Z; Alt+Z; draft-only undo/redo, not journal rollback |
| `editor.previous`, `editor.next` | Up/Down; exact history/draft restoration |
| `editor.backspace`, `editor.delete`, `editor.clear`, `editor.complete` | Backspace, Delete, Ctrl+U, Tab; grapheme deletion, clear, completion |

Hotkeys retain exact underlying draft/caret **and undo history**; modal queries have separate edit history and cannot become provider input through undo. There is no general action executor in the passive view. `/help` in both renderers documents new editing keys, paste bounds and unsupported capabilities directly to users.

## Per-setting native support map

The following inventory covers every canonical `AgentSettings` top-level field; nested groups inherit the stated policy unless listed separately. Schema acceptance is storage validation, never proof of a host consumer. The existing [settings trust/merge contract](./resources-and-settings.md#agent-settings) and [theme source policy](./themes.md) remain authoritative.

| Field(s) | CLI status and lifecycle |
|---|---|
| `defaultProvider`, `defaultModel`, `defaultThinkingLevel`, `modelThinkingLevels`, `thinkingBudgets`, `enabledModels` | Consumed at startup and interactive reload, with CLI/session model choices and capability clamps |
| `steeringMode`, `followUpMode` | Consumed; reload refreshes Core queue-delivery defaults |
| `defaultTools`, `codemode` (mode, inlineBudget, limits) | Consumed by selected loadout; reload, with unchanged authorization/absolute ceilings |
| `externalEditor`, `shellPath`, `shellCommandPrefix`, `npmCommand`, `providerApiKeyCommands` | Consumed executable trusted configuration; reload, no authority granted by parsing |
| `defaultProjectTrust` | Consumed agent-directory-only policy; fresh trust on reload; explicit process decisions remain pinned |
| `sessionDir`, `tuiMode` | Consumed at startup only; no relocation or renderer replacement on reload |
| `compaction`, `branchSummary` | Consumed bounded policy; reload; navigation generation remains explicitly requested |
| `theme`, `themes` | Consumed native palette/source selection and live reload; explicit CLI/environment/manual selection retains its precedence |
| `quietStartup` | Consumed full/header/quiet startup policy; reload saves future preference, never replays welcome |
| `transport`, `httpProxy`, `httpIdleTimeoutMs`, `websocketConnectTimeoutMs`, `retry` | Consumed provider/agent policy; reload, with existing scope/deadline rules |
| `packages`, `extensions`, `skills`, `prompts`, `enableSkillCommands` | Consumed bounded trust-gated resource discovery/activation; reload |
| `doubleEscapeAction` | Real TTY only, current effective value after reload: `tree` (default), `fork`, `none`. Two consecutive physical Escapes less than 500 ms apart on a trim-empty draft, with no other operation or dialog owning the keys; existing cancellation and split Alt+Enter take precedence |
| `treeFilterMode` | Initial filter for each new tree selector after startup/reload: `default`, `no-tools`, `user-only`, `labeled-only`, `all`. Cycling is local and does not write settings |
| `hideThinkingBlock` | Hides native visible reasoning indicators and cached thinking presentation only; model blocks, machine events, history and accounting are unchanged. |
| `fullscreenExitOutput` | `transcript` (default) replays only the bounded fullscreen transcript presentation onto the primary terminal after leaving the alternate screen; `resume-hint` omits replay. A persisted session can print its native resume command in either mode. Temporary editor handoff does not replay. |
| `fullscreenScrollbar` | `auto` (default) reveals the overflow track on scroll/hover and hides it after one idle second; `always` draws it and `hidden` removes its hit target. Drag the thumb or press the track to change viewport position. |
| `fullscreenWheelScrollLines` | Integer 1–100 or `auto` (default): one line per event on local macOS; bounded acceleration to six lines elsewhere and over SSH. Alt+wheel multiplies by five. Fullscreen SGR mouse frames are not draft input; regular TTY keeps native scrollback. |
| `fullscreenCopyOnSelect` | `true` (default) copies the selected rendered transcript text on release; `false` keeps the highlight and reserves an otherwise unbound `Ctrl+X` for explicit copy. The captured text is control-safe/redacted, cell-aligned and at most 64 KiB. |
| `editorPaddingX`, `outputPad`, `autocompleteMaxVisible`, `showHardwareCursor` | 0–3 editor cells (regular prompt inset or fullscreen inset), 0/1 transcript inset, 3–20 visible completions without changing the common prefix, and native hardware or drawn grapheme-aligned caret in fullscreen. Regular retains readline's hardware caret. |
| `markdown.codeBlockIndent` | Safe single-line prefix for fenced code display, not a source rewrite. Default two spaces. |
| `images.autoResize` | Effective for new model-owned prompt/post-hook tool data-images before persistence; false preserves supported-format original data. Virtual prompts use [last-successful physical/default limits](../providers/image-preparation.md#routed-image-policy-04b-partial), tools the current physical responder. 04b preparation is delivered, data-backed native inputs only; no URL fetch/history rewrite/terminal rendering authority |
| `images.blockImages` | Effective for outgoing user/tool conversation images, before routing and after provider hooks; disabled-text placeholders, unchanged prepared history and later re-enable. [Scope/evidence](../providers/image-preparation.md#conversation-image-blocking), not global image-service/network blocking |
| `terminal.hyperlinks` | `auto` (default) detects a known direct terminal; `false` disables, `true` explicitly opts in where not blocked by a multiplexer. Only host-constructed complete HTTP(S) links with no credentials or controls. No URL is opened or fetched by AiHarness. |
| `terminal.showTerminalProgress` | `false` by default. Opt-in OSC 9;4 indeterminate progress for owned Main agent runs, refreshed once a second and cleared at settlement, handoff or exit. Terminal/emulator support is independent of the native footer. |
| `terminal.showImages`, `terminal.images`, `terminal.imageWidthCells` | Current admitted tool image preview only; `showImages: false` or `images: false` keeps text, `images: auto` detects a direct known terminal, explicit `kitty`/`iterm2` selects the encoder (multiplexers stay off). Width defaults to 60 cells and is clamped to the viewport and 80 cells. |
| `markdown.mermaid` | `streaming` (default) projects a completed assistant Mermaid fence during the response; `final` waits for settlement; `off` keeps the source and does not start a renderer. See [local diagram presentation](#local-diagram-presentation). |
| `terminal.clearOnShrink`, `terminal.trueColor` | Unsupported stored-only fields. Main caps automatically detected RGB at 256 colors on GNU `screen*` TTYs except `*-direct` and tmux. Explicit `FORCE_COLOR` keeps its own priority. |
| `cacheWarming` | Consumed per provider turn; default `idle`, optional `off`/`streaming`, potentially billable economic/time-bounded replay; see [dispatch policies](../providers/model-dispatch-policies.md) |
| `notices`, legacy `showCacheMissNotices` | Both hosts present up to 500 active-branch notices at startup and idle boundaries. Four independent [display flags](../providers/model-dispatch-policies.md) default off. `/settings` reports their sources; `/reload` affects subsequent display, never erases printed lines or disables billable warming. |
| `collapseChangelog` | Consumed for fresh-session package notes in both real TTY hosts: condensed package/version lines versus inert full text; silent initial baseline, acknowledge after output/flush, no resumed/forked or print/JSON/RPC output. Future-startup preference only; no AiHarness changelog authoring |
| `warnings.anthropicExtraUsage` | Defaults on. Once per interactive terminal, warns when the selected `anthropic` adapter is the native subscription OAuth adapter. No auth lookup, extra provider request, account balance or billing confirmation. API-key and unverified raw-token lanes do not qualify; print/JSON/RPC remain unchanged. |
| `lastChangelogVersion`, `enableInstallTelemetry`, `enableAnalytics`, `trackingId`, `deviceId` | Unsupported stored-only; no implied update or telemetry implementation |

`queueMode`/`websockets` legacy intent has the documented native migrations; `$schema` is editor metadata, not behavior. Native timeout bounds/global-only rules and package/resource dialects still apply.

Each configured unsupported field produces a fixed value-free warning on interactive startup/reload, even when set to `false`; nested values are never printed. `/settings` marks it `unsupported by CLI (stored only)` with source scope. The command distinguishes the **saved** theme/mode from the actual active palette and startup-selected renderer. Headless channels receive no new unsupported-terminal banner. Unknown/invalid field diagnostics, project trust and schema behavior are unchanged; no settings are deleted or rewritten.

## Critical flows and invariants

1. Capture paste bytes before decoder/action dispatch → bound/normalize/sanitize complete text → insert once into the draft → explicit Enter alone admits commands/provider work. A paste is one undoable edit. Never feed embedded LF to `readline.write`.
2. Regular readline uses `historySize:0` and application history: Node 24 otherwise normalizes/reverses LF entries. Publish owned `line`/`cursor` using their writable runtime properties (Node types mark them readonly), then call public `prompt(true)`; late asynchronous status refreshes also preserve the current draft/caret. Do not call private readline methods. Fullscreen uses the same editor model with host-owned rendering.
3. Suspend draft/undo before passive view → use separate modal input/history → restore exact suspended state; retirement cannot publish late editor replacement.
4. Enable bracketed paste only after interactive driver admission; disable during external editor handoff and before owned cleanup. Fullscreen resize listener is released by the input owner. No terminal sequences enter print/JSON/RPC.
5. Fullscreen command-output redraws show `editor busy` until the host releases foreground input ownership; output alone is not settlement. Active provider streaming retains steering/follow-up hints, and interrupt/concurrent-input admission stays unchanged.

## Associated tests

- `packages/cli/src/cli/{lifecycle,interactive-settlement-process,headless-signal-process}.test.ts` and `tests/functional-parity/installed-executable.test.ts`: private marker, held append, shutdown receipt, duplicate stream failures, one-shot notice and independent headless settlement.

- `packages/cli/src/cli/package-release-notes.test.ts` and the `release-notes` variants in `cli/terminal-interactions-process.test.ts`: awaited output-before-ack, failed output leaves unread, condensation, silent initial baseline, empty-session resume suppression, real regular/fullscreen updates and unchanged seen state/valid machine output across print/JSON/RPC. Core owns persistent scope/highest-seen semantics; see [publisher notes](../extensions/events-and-packages.md#publisher-release-notes-and-owned-acknowledgement).

- `packages/cli/src/tui/terminal-interactions.test.ts` and `cli/terminal-interactions-process.test.ts`: executable native components (command/direct/model tools, framed paste, resize, errors and disposal) alongside bounded confirm/select/input/editor, exact duplicate-label values, Unicode/word/undo/multiline editing, updates/deadlines/abort/stale-generation control, commands/direct/model tools, PTY draft restoration/inert paste/cancel/stop/exit; installed-executable subset reruns both real hosts outside checkout.
- `packages/cli/src/tui/terminal-settings.test.ts`: implemented warming/notice modes are not stored-only warnings; `cli/cache-notices-process.test.ts` verifies actual regular/fullscreen historical visibility without provider work.
- `packages/cli/src/cli/session-navigation-pty.test.ts`: real regular/fullscreen entry trees, five filters, search, summary choice/cancellation, idle/disabled/busy Escape, draft/caret and durable branch/fork behavior. `tests/functional-parity/installed-executable.test.ts` independently covers the packed PATH-bin selector and literal print/JSON `/tree`.
- `packages/cli/src/tui/editor-state.test.ts`: grapheme deletion/movement, word/newline/undo/redo/caret and bounds; `fullscreen-input.test.ts` and `utils/terminal-actions.test.ts`: host actions, history, cancellation and retirement.
- `packages/cli/src/utils/keypress-gate.test.ts`: actual readline no-dispatch fragmented UTF-8/control paste, whole oversized rejection, unfinished retirement and ordinary theme filtering.
- `packages/cli/src/tui/fullscreen-ui.test.ts`: actual multiline frames, narrow/short resize/cell bounds, streams/panels, scrollbar visibility and cleanup; `fullscreen-selection.test.ts`: multi-click, wide graphemes and copy ranges; `terminal-text.test.ts`: control filtering and huge grapheme width controls.
- `packages/cli/src/cli/fullscreen-pty.test.ts`: emitted CLI wheel/drag, split packets, copy-on-select and explicit clipboard escape, cleanup, HTTP(S) hyperlink/fallback, and primary-screen transcript/resume output without draft/private fields or journal changes. The installed PATH-bin selector independently exercises fullscreen clipboard bytes, enhanced keyboard, hyperlinks and `resume-hint` cleanup.
- `packages/cli/src/cli/terminal-{keyboard,graphics}-pty.test.ts`: actual raw-terminal Kitty/xterm negotiation and key editing, opt-in progress/clear, and Kitty/iTerm/base-text paths for an admitted tool result under loopback-only transport; `terminal-presentation.test.ts` verifies bounds, capability and hostile-control fallback.
- `packages/cli/src/cli/keybindings-process.test.ts`: both genuine PTYs, exact Unicode/multiline persisted input, undo/redo, resize/history, remapped words, active-versus-stored settings and reload. `tests/functional-parity/wsl-terminal-probe.ts` separates the ordinary Linux profile from WSL, with synthetic clipboard peers, untrusted refusal, stale import and installed editor controls.
- `packages/cli/src/cli/{keybindings-escape-process,keybindings-scroll-process,theme-sources-process,editor-theme-validation-process}.test.ts`: real escape/queue/scroll/source/reload and invalid palette controls; `utils/theme-schema.test.ts`: all 58 tokens and real palette loads.
- `packages/cli/src/tui/{theme-manager,theme-input-filter}.test.ts`: safe bounded probes and report filtering; `tests/functional-parity/installed-executable.test.ts`: genuine packed PATH-bin hosts, exact multiline/Unicode/undo/resize, passive view/reload and byte-exact schemas outside checkout.

## Common Changes

- Add an editor operation in `editor-state.ts`, declare its native action/default in `terminal-actions.ts`, and exercise both actual PTYs; update the 29-action inventory/page expectations deliberately, not by weakening assertions.
- Support a stored-only setting by implementing its actual consumer and lifecycle in both applicable hosts, removing only its matching unsupported entry, then testing dispatch/reload/negative authority. Never equate JSON-schema acceptance with implementation.
- Extend terminal protocols only with explicit negotiation, bounds, cancellation and cleanup tests; keep terminal-generated input separate from pasted or untrusted provider text.

## Local Diagram Presentation

On a physical Main TTY, assistant fences render as inert Unicode using `lovely-mermaid` 0.3.3. Only complete backtick/tilde Mermaid fences outside another code fence are eligible. No network, browser, link directive execution, remote renderer or raw OSC/CSI from the diagram. The owned worker accepts at most 8 KiB and 64 source lines per diagram, four diagrams per response, a one-second deadline, bounded heap and a bounded plain-text result. A refusal, warning, oversized or over-wide result preserves the source. When an otherwise valid drawing exceeds the available width, show the required and available cell counts at settlement only. Do not copy renderer diagnostics or persist this notice. Print/JSON/RPC, journals, export and provider input retain literal source; cached fullscreen presentation is not restored from or written to the journal.

Regular terminal scrollback cannot repaint emitted bytes: it holds only a bounded fenced suffix (at most 64 KiB) to preserve output order. In `streaming`, a completed fence can appear before the run ends. In `final`, any earlier ordinary text can stream while the held suffix is emitted at settlement. Fullscreen `final` can show the literal source during streaming and replace it only after the accepted response. Resize to a narrower viewport can withdraw a previous projection without re-running the diagram during repaint. Stop/failure/retired owners do not publish a late rendered result.

## Related Domains

- [CLI interface](./cli-reference.md): invocation, queues, sessions and command routing.
- [Terminal themes](./themes.md): palette formats, safe probes and trusted reload.
- [Native extension contract](../extensions/native-extension-contract.md): plain-text panels, native executable components and foreign-renderer ABI boundaries.

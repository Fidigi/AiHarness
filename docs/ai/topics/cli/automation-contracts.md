# Automation Contracts

> **Navigation:** Read [project-map.md](../../project-map.md) first, then the [cli-reference overview](./cli-reference.md) for shared entry points and contracts.

## Overview

Owns CLI JSON events, JSONL RPC and native command framing. Keep stdout purity, request bounds and cancellation distinct from terminal presentation. Historical evidence does not replace current-checkout validation.

## Public Contract and Parity Policy

AiHarness owns its executable syntax, JSON/RPC envelopes, session schema, extension API and Core exports. Functional comparison never requires a reference package import or a drop-in foreign interface. `AI_HARNESS_CORE_API_VERSION` is `2` after the deliberate `fetchWithRetry`/`formatDate`/`deepClone` removal; `AI_HARNESS_EXTENSION_API_VERSION` remains `1`, supplied to extension factories as `api.version`. Session JSONL is v2, and the JSON event header is v3. The retired RPC `method`/`params` shape is deliberately rejected with `INVALID_REQUEST`.

`tests/functional-parity/fixtures/manifest.json` maps behavior-level scenarios to every `CLI-RUN-*`, `CLI-SES-03–04`, `CLI-EXT-02` and `CLI-AUT-*` audit family requested by the harness. Checked-in positive and negative goldens cover process exits/channels, JSON/RPC transcripts, current and legacy sessions, extension loading/interactions, and built-package TypeScript/runtime probes. Mapping a criterion means its public boundary is guarded; it does not close behavior that remains incomplete inside that criterion.

Canonicalization is intentionally narrow: temporary paths, UUIDs, timestamps, measured durations, generated workspace IDs and JSON object-key order are unstable. Event order, record count, payload meaning, usage, failures, exit status and stdout/stderr assignment remain exact. Goldens have no implicit update mode and must be edited and reviewed deliberately. Run the focused Docker target with `make test-parity`; the root `make test` includes the same suite.

The separate `tests/functional-parity/installed-executable.test.ts` rebuilds Core/CLI, creates real offline npm archives and installs literal tarball paths outside the checkout. It invokes the installed bin through PATH and checks help/version/unknown exits, trusted contributed options, reviewed print/JSON/RPC goldens, genuine public declarations, fresh CommonJS entry reload and QuickJS worker/WASM resolution. Packages remain private: local archive installation is proved, not registry publication or clean online dependency resolution. The [EN](../../../contributors/en/installed-cli.md) / [FR](../../../contributors/fr/installed-cli.md) guides specify the real copied-dependency/existing-cache fixture and read-only, network-none Docker command.

## JSON Event Contract

`--mode json` reserves stdout for LF-delimited JSON objects through a serialized writer that waits for stream acceptance. Its first object is a version-3 session header; each supplied prompt then emits agent, turn, user/assistant message, text/reasoning delta, tool execution start/update/end, result, usage, terminal agent, and settled events. Assistant updates omit cumulative message/partial snapshots, tool-call starts retain normalized `id` and `toolName`, and streamed tool snapshots stay bounded. Diagnostics and accidental extension writes are redirected to stderr.

```bash
ai-harness --mode json --no-session "Review this repository" 2>/dev/null
```

Consumers must read stdout continuously and split only on LF. `message_end.message` is authoritative. The mode exits after all supplied prompts and returns nonzero when execution fails. Provider failures before the first delta use bounded retry and emit `auto_retry_start`/`auto_retry_end`; threshold compaction is wired through `compaction_start`/`compaction_end`, including summary usage when available. Usage separates uncached input, cache read/write and output; unknown models do not receive fabricated zero prices. Steering/follow-up queues and summarization-retry records remain RPC/runtime-only or incomplete.

## RPC Contract

The canonical request has a `type` and optional string `id`. Its correlated response is `{type:"response",command,success,data|error}`; uncorrelated lifecycle events can arrive between responses. Input and output are strict LF-framed JSONL—U+2028/U+2029 inside strings are not delimiters—and stdout is reserved before extensions load. Responses and events share one backpressured delivery queue; an asynchronous sink failure is terminal, stops later delivery, and is surfaced during command handling or shutdown.

```json
{"type":"get_state","id":"state-1"}
{"type":"prompt","id":"prompt-1","message":"Review this repository"}
{"type":"follow_up","id":"follow-1","message":"Now summarize it"}
```

`{"type":"reload_context_settings","id":"context-1"}` passively reloads only `compaction` and `branchSummary` at idle, with fresh trust and startup-pinned source roots. Successful data is `{cancelled:false,reloaded:["compaction","branchSummary"]}`; abort/EOF/close before publication returns `{cancelled:true,reloaded:[]}`. Any settings diagnostic leaves prior policy unchanged. Provider/model, thinking budgets, executables/resources, queues and session directory remain startup/current values, not a general RPC reload. Safe reads and abort remain available during preparation; competing foreground requests are refused. `get_state.autoCompactionEnabled` combines global enablement with session opt-out.

Implemented groups include prompt/images and discovered prompt/skill expansion; immediate extension commands; steer/follow-up/queue clearing/abort and new sessions; state/messages and bounded cached configured-provider model listing, switching and cycling through the shared catalogue and ordered `--models` exact/fuzzy/glob scopes with per-entry thinking; capability-clamped thinking/queue modes; manual and threshold compaction; provider and summarization retry controls; trusted bounded bash with awaited incremental chunks, abort, private truncated `fullOutputPath` files and 24-hour cleanup; raw-history usage plus known-model context estimates; export/switch/in-place fork/clone/raw-entry/nested-tree/name/command discovery. Prompts acknowledge `started`, `queued`, `handled`, or errors before asynchronous events complete. Steering is injected after tool results before the next model turn, while follow-ups start a later agent lifecycle. Queue, thinking, session-info, retry, compaction, bash-update, and extension UI request records share the serialized stdout writer, and `abort_bash` waits for command cleanup before acknowledging. Built-in providers await stream consumers; a bounded pending queue terminates extension providers that ignore callback backpressure. Remaining functional gaps include authoritative metadata for every dynamic model, append-only schema evolution, exact branch/clone labels and summaries, complete tree accounting, every UI/extension method, exact concurrent ordering, and a complete native extension lifecycle.

**Breaking transition (2026-11-17, COMP-01):** the old `{id,method,params}` engine (`system.ping`, custom session/provider methods, and `chat.send`) is removed without an adapter. Any envelope containing `method` or `params`, including a hybrid with `type`, returns the fixed uncorrelated record `{"error":{"code":"INVALID_REQUEST","message":"Legacy method/params RPC is not supported. Use type commands."}}`. It performs no command/provider/session mutation. Use canonical `type` commands instead; canonical responses/events, JSON v3 and journal v2 are unchanged. Normal startup session flags work in RPC; use `--session` instead of interactive-only `--resume`. `--session-dir`, `AI_HARNESS_SESSIONS_DIR`, or settings `sessionDir` can isolate persistence, and `--no-session` keeps it in memory. Startup provider/model/API-key/thinking, instructions, settings resources, queues/retry/compaction, extensions, and tool selection are honored. Never write logs or TUI control sequences to stdout.

### RPC input budgets

Each complete JSON payload is limited to **32 MiB of UTF-8 input bytes**, excluding LF and an optional terminal CR. Final non-LF frames remain supported. The framer pulls bounded chunks and suspends reading when accumulated plus pending/in-flight handler input reaches **64 MiB**; each handler releases its byte lease only after settlement, including response delivery. CR may be conservatively charged until framing completes. The independent 256-handler cap remains.

An individually oversized frame is rejected during accumulation, before JSON parse or dispatch. Stdin is closed, active work is cancelled through existing ownership and cleanup is awaited; the CLI emits the fixed `RPC_FRAME_TOO_LARGE` diagnostic on stderr and exits nonzero. Refused bytes/IDs are not echoed. Already-admitted writes finish: this does not promise rollback. Ordinary malformed JSON retains its existing parse-error handling. Stream-owned prefetch, decoded strings/objects/images and other runtime state are not a process RSS cap; command/model/persistence limits still apply after admission.

### RPC extension UI

`get_extension_ui` returns a detached version-1 process-local snapshot of pending requests in admission order and last plain-text presentation intents. It accepts only `type` and optional string `id`; replay neither re-admits requests nor repeats notifications. RPC context supplies optional immutable `ui` capability metadata and `setStatus`, `setWidget`, `setTitle`, `setEditorText`; custom/terminal rendering is explicitly unsupported. Request Promises expose host-owned same-ID update/individual close capabilities. Replies validate current schemas, and host cancellation emits `extension_ui_closed`; normal valid replies remain wire-compatible. Signals bypass JSON redaction and retain listener cleanup. Admission/update/state/count/timeout bounds fail without discarding previous state. Abort cancels pending requests; successful session changes retire them; EOF/signals close the bridge before joining commands, preventing an unanswered dialog from hanging shutdown. Presentation is process-wide, not session persistence or executable editor input. See the [EN contract](../../../contributors/en/rpc-extension-ui.md) / [FR contract](../../../contributors/fr/rpc-extension-ui.md) for exact records, bounds and limitations. Existing JSON/RPC goldens remain unchanged.

### Session accounting and management

`/session [-a|--all]` reports full ID, actual file or memory-only state, active ancestor versus full-history message/command counts, normalized token/cache counters, known/partial/unknown cost and a separate effective-context estimate. The shared Core `getSessionAccounting` includes pre-compaction work and summary-call usage, counts authenticated outer nested usage once and never reads progress/details for billing. Published price fallback requires the historical entry's own provider/model; missing measurements cannot become a free request.

RPC `get_session_stats` retains its legacy full-history response by default. Explicit boolean `includeAccounting: true` adds `accounting: {active, history, activePathComplete}` and context tokens even for unknown context windows (`contextWindow`/`percent`: null). Invalid option values fail with a correlated error. A known subtotal is not an authoritative total when any accountable entry or nested work is unpriced; legacy `cost` is then null. Existing empty-session framing/goldens remain unchanged.

`/name`/`/rename`, `/list [query]` and `/switch <id-or-number>` retain naming/search/resume. A numeric selector must be a complete positive safe integer; malformed prefixes cannot select another session. `/delete <id>` refuses the active session: use `/new` or `/switch` first. Inactive deletion still awaits Core's stable no-follow persistence before removing memory state. This does not deliver the separate full global picker or automatic branch-summary generation.

## Command Contract

Built-in metadata and handlers live in `commands/handler.ts`; extension commands are resolved after built-ins. The registry includes conversation/session lifecycle, provider/model/thinking, compaction/branching, import/export/share, resources, read-only effective `/settings`, extensions/tools/trust/reload, clipboard/search, and quit operations. `/trust` reports exact versus inherited provenance, can save an exact allow or refusal, can allow the parent for descendants, can forget the exact decision, and lists both positive and negative decisions. `/share [hours]` accepts only 1–168 hours, sends credentials only to an HTTPS server or direct loopback HTTP server, disables redirects, and bounds/validates the response before displaying its value.

While an interactive response is active, `Enter` queues steering for the next model boundary and `Alt+Enter` (or `Ctrl+Q` where the terminal reserves modified Enter) queues a follow-up after steering work settles. Core applies `steeringMode` and `followUpMode`: `one-at-a-time` delivers one queued message per response, while `all` delivers the pending kind as one boundary batch. `Alt+Up` restores pending text to the editor; interruption restores it automatically. Both terminal renderers accept input without serializing it behind the active provider call. Commands and direct shell input are restored rather than run concurrently. Their shared terminal decoder waits briefly to distinguish lone `Escape` from split `Alt+Enter`; lone `Escape` aborts active provider/tool/shell work or cancels multiline input, but does not exit an idle CLI. `Ctrl+C` retains the idle-exit behavior.

Interactive input beginning with `!` bypasses provider execution and runs in the trusted startup cwd. `!!` sets `excludedFromContext`; both variants stream into regular/fullscreen renderers, persist a parented command entry, participate in input/session history, and are cancelled with `Escape` or `Ctrl+C`. Core bounds stored output to 50 KiB for this adapter. On truncation the terminal reserves part of its display budget for the final tail. Complete logs, when available, are owner-only temporary files retained for 24 hours. Agent settings `shellPath` and `shellCommandPrefix` apply to direct commands and the model `bash` tool and refresh interactively. The same parser and `ShellCommandRuntime` serve Web direct commands; the server file is only a compatibility re-export.

For `!`, `!!` and direct RPC `bash`, ordinary temporary storage errors do not block an admitted command or cause a retry. If output is truncated, a failed open, write or close yields a path-free `fullOutputError` code instead of a `fullOutputPath`. Check `exitCode` and `cancelled` separately. The command record keeps the reason for RPC `get_messages`, terminal notices and eligible model context, including after reload. Complete short results need no warning. Unsafe destinations, output limits, trust and cancellation still apply. The model `bash` tool and Web commands do not acquire a new file sink.

User-visible command help also exists in both TUI implementations. Never add a command only to the handler.


## Common Changes

- Change a contract here only after inspecting its named implementation and colocated tests; use the [overview](./cli-reference.md) for shared entry points.
- For a cross-host change, follow the package boundaries in [project-map.md](../../project-map.md) and retain distinct CLI, HTTP and browser evidence.

## Associated Tests

Use the test paths named in the sections above and the [shared evidence inventory](./cli-reference.md#associated-tests). Historical counts do not replace running the relevant current tests.

## Related Domains

- [Domain overview](./cli-reference.md) — shared contracts and entry points.
- [Run lifecycle](../sessions/run-lifecycle.md) — related domain contracts and cross-package ownership.

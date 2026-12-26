# Terminal Components

> **Navigation:** Read [project-map.md](../../project-map.md) first, then the [native-extension-contract overview](./native-extension-contract.md) for shared entry points and contracts.

## Overview

Owns executable terminal-component lifecycle and the distinct interactive terminal and headless Server/Web adapters. Core exports alone do not grant host capabilities. Historical evidence does not replace current-checkout validation.

## Explicit executable component lifecycle (Core only)

`TerminalComponentSession<T>` and its types are exported from the public Core root. The caller explicitly supplies a factory, positive safe-integer `{columns, rows}`, an owner/operation `AbortSignal` and `onInvalidate`. The factory receives a frozen `{signal, requestRender, complete}` context and may return a component asynchronously. The component supplies synchronous `render(size): readonly string[]`, optional `handleInput(data: string)` and `dispose()`. These are native contracts, not Pi TUI/theme/keybinding aliases.

The host schedules renders: `needsRender`, `render()`, `input(data)`, `resize(size)` and `close()` expose no terminal or browser transport. Frames contain detached frozen lines/dimensions. Consumed input returns true even if its handler completes or fails, preventing replay into a conversation editor. `result` resolves once to completed/value, cancelled or failed with fixed `TERMINAL_COMPONENT_FAILED`; exceptions are not exposed. Completion/close/abort retire callbacks and invoke disposal once. `ready` resolves on mount or settlement even when a cancelled factory ignores abort; any late component is disposed without mounting. Invalid asynchronous render/input returns fail closed with their rejections observed; disposal rejection is drained without delaying settlement. This withdraws authority, not privileged Node execution or external effects.

`ExtensionRuntimeContext.requestTerminalComponent` is an optional host-injected native requester accepting a factory and `{title, signal?, web?}`. Only the installed-package Web adapter uses `web`. Registry-registered commands/tools wrap it with the exact extension generation plus invocation lifetime; tool/caller cancellation is combined. Unload, invocation return or throw retires pending components and retained requesters, including commands retained across same-ID reload. Tool hooks cannot replace this captured host capability through a context patch. An absent host stays absent and legacy synchronous commands stay synchronous. Hooks with a native context receive the same scoped requester, additionally retired on unsubscribe and on their explicit host signal. Context patches restore the original host requester rather than propagating a retired per-hook capability; frozen hook event views stay frozen.

[IMPORTANT] This primitive does not load extensions, authenticate client input or supply an adapter. Registry command/tool wrappers bind unload/settlement when an explicit host injects the requester; hosts must still bind fresh authorization and their operation lifetime, enforce frame/input/queue limits, redact/admit output before I/O, choose style/key semantics and own focus, scheduling and reconnect. Invalidation is a notification, not an automatic render loop; hosts defer work and apply backpressure, using `needsRender` for reentrant dirty marks. No hard preemption, sandbox, ANSI/HTML permission, terminal support or Web headless delivery follows from the Core export alone. Existing support-table exclusions remain current.

### Interactive terminal adapter

CLI `tui/terminal-interactions.ts` and command-context forwarding supply the requester only on real TTYs. Components share the existing16-entry FIFO and draft suspension with declarative dialogs. Rendered/redacted output retains filtered SGR only, resets styles before host chrome and rejects a whole frame above16,384 UTF-8 bytes; existing128,000-byte dialog/512,000-byte aggregate limits remain shared, not doubled. Resize uses current terminal dimensions; invalidations coalesce through an immediate callback and only dirty components rerender. Queue admission precedes factory execution.

Ordinary keys go only to the head component; Escape cancels, Ctrl+C/Ctrl+D remain host interrupt/exit controls. Paste is control-filtered and delivered as native bracketed-paste data, never dispatched as host commands. Owner/caller abort, invocation settlement and generation cancellation remove pending work and scheduled redraws; errors return fixed failed results. Real regular/fullscreen PTYs and genuinely packed installed PATH-bin PTYs verify commands, direct/model tools, resize, paste, cancel/stop, disposal and draft restoration. These receipts do not supply a headless browser adapter or a foreign component ABI.

### Headless Server/Web adapter

Server explicitly enables Core `AgentRuntimeOptions.terminalComponents` and supplies `resolveTerminalComponentCwd` through the allowed-root `WorkspaceManager`. Request/input admission rechecks saved trust and canonical session cwd; clients cannot supply a factory or new scope. `createTerminalComponentRequester` captures the UI epoch before command awaits. Ordinary native command frames own their HTTP-disconnect lifetime independently of model execution. An admitted floating Web component can reconnect to the same live command after a page reload. Model-tool UI additionally belongs to its run. Owner/reload, delete, trust/workspace refusal and runtime close retire pending work; `closeTerminalComponentHost` detaches deletion observation and refuses later admission. SDK runtimes do not enable this host implicitly.

`AgentStateSnapshot.components` carries complete cached frame state; passive reads never render. Session-scoped `extension.component` deltas carry one changed request or resolved ID, never factories/results and never a fabricated run ID. SSE may coalesce each component's replacement frames; full snapshots restore reconnect/cold views. Frames share the existing16-entry/128,000-byte-per-record/512,000-byte-session capacity with declarative dialogs. Output is redacted/control-filtered SGR and ≤16,384 UTF-8 bytes. Default headless dimensions are80×24; resize uses existing native Server terminal bounds (20–500 columns,5–200 rows).

Authenticated `POST /api/agent/sessions/:sessionId/components/:id/input` takes `TerminalComponentInput`: current `revision`, one `data` string or up to16 `keys` totaling16,384 UTF-8 bytes, optional dimensions, or `cancelled:true`. Stale/foreign/non-head input is refused; safe cancellation can retire the same ID after a frame update. Batches preserve per-key callbacks and discard remaining keys on completion. Web serializes bounded keyboard batches in250-ms windows without raising HTTP quotas or retrying429s. The native fallback's lazy dialog/ANSI renderer shows only inert text/styles, guards view/sequence/ID ownership, restores frame state, and supports cancellation/framed paste. Actual HTTP, emitted Server and real browser evidence are separate from helpers and installed terminal consumers.

### Isolated installed Web components

An enabled package's actual tool or command can supply `{web: {entry}}` to `requestTerminalComponent`. `entry` names one self-contained sibling `.js` or `.mjs` file, at most 256 KiB. Only an installed registration with current saved workspace trust can bind it, not a local standalone file, request parameter or model-generated path. The native factory still supplies `render`/`handleInput` for TTY and fallback. Its optional synchronous `renderWeb()` publishes JSON state and `handleWebMessage(value)` handles an isolated UI intent. A direct tool's card binds the live call ID; a command's UI floats. A command can instead `await context.openWebPanel(factory, options)` to open a nonblocking tab (boolean admission; CLI and unrelated runtimes do not supply this capability).

The browser requests immutable bytes for the exact live frame from authenticated `GET /api/agent/sessions/:sessionId/components/:id/module?cwd=…`. It never loads an entry URL from the package or sends code through the journal or SSE. `WebComponentFrame` puts only the audited shell in a sandboxed iframe with opaque origin; the package's module runs in a worker under its restrictive CSP, not against either DOM. The worker's `mount({render})` returns `update(state, theme)` and optional `input(action, value)`. Functions implement custom stateful behavior and return a bounded tree of inert UI elements and named inputs, not HTML, CSS, URLs or custom host slots. The iframe verifies its parent; the parent verifies the exact frame window, channel and revision. Rendering failure falls back to native interaction controls.

Intents from widget input go through the ordinary component input endpoint as `{revision, webMessage}` with bounded JSON (16 KiB, as for outgoing Web state), independently of terminal keys. The Server rechecks the owner, exact session/workspace, scope/current revision and trust. Close cancels the exact component; Stop cancels a tool card with its run but does not close an independent command panel. Panels and reconnectable floating components can live for up to one hour. Reload renegotiates with the same live server component; unload/reload of the owner, delete, committed trust refusal, or server shutdown removes admission. The browser does not persist component state, and no authority to resurrect a component comes from session history.


## Common Changes

- Change a contract here only after inspecting its named implementation and colocated tests; use the [overview](./native-extension-contract.md) for shared entry points.
- For a cross-host change, follow the package boundaries in [project-map.md](../../project-map.md) and retain distinct CLI, HTTP and browser evidence.

## Associated Tests

Use the test paths named in the sections above and the [shared evidence inventory](./native-extension-contract.md#associated-tests). Historical counts do not replace running the relevant current tests.

## Related Domains

- [Domain overview](./native-extension-contract.md) — shared contracts and entry points.
- [Security](../security/security.md) — related domain contracts and cross-package ownership.

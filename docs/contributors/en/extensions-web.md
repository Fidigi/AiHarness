# AiHarness Extensions — Web UI Bridge and Declarative Interactions

## Table of Contents

- [Overview](#overview)
- [Choose a native author entry point](#choose-a-native-author-entry-point)
- [Custom Web cards and tabs](#custom-web-cards-and-tabs)
- [Loading and atomic reload](#loading-and-atomic-reload)
- [Widgets, notices and interactive requests](#widgets-notices-and-interactive-requests)
  - [Interaction types](#interaction-types)
  - [Lifecycle](#lifecycle)
  - [Optional form loading and focus](#optional-form-loading-and-focus)
  - [Detached host queue contract](#detached-host-queue-contract)
- [Security and loader limits](#security-and-loader-limits)
- [Administration via Settings](#administration-via-settings)

## Overview

Web extensions execute in the Server's Node process. The browser receives cleaned metadata, declarative requests and inert presentation data. Only an explicitly declared browser module from an installed package can run in the isolated Web adapter; the server's own extension code is not served. For executable CLI extensions, see [extensions-cli.md](./extensions-cli.md).

## Choose a native author entry point

Write a default-exported factory taking the native `ExtensionAPI`; for TypeScript, import `ExtensionFactory` from the public `@ai-harness/core` root. A package can list its relative entry files in `package.json` under `aiHarness.extensions`. Install it in the intended scope, then explicitly reload resources in the addressed Web session. A project's executable resources still require saved trust. A catalogue entry is not proof that the executable generation has been admitted.

Choose by effect rather than porting Pi objects or Pi Web browser modules:

| Author effect | Native entry point and host boundary |
|---|---|
| Slash command or tool-driven action | `api.registerCommand` for native slash dispatch; `api.registerTool` for a tool exposed under the host's tool policy. Neither registers a browser event handler. |
| Dialog, status or widget | `context.requestInteraction` for a Web form on an active run; `context.notify` for a notice. `api.registerUI` supplies supported plain-text placements: Web takes run-admitted header/status widgets, not terminal footer/title. Real TTYs have their own dialogs; RPC's optional `context.ui` is a separate adapter. |
| Message or tool presentation | Use `api.registerMarkdownRenderer` for display-only assistant/tool Markdown, `api.registerMessageRenderer` for a visible custom message type, or `api.registerToolRenderer` for an exact tool's call/progress/result. These [native display hooks](../../ai/topics/extensions/command-and-presentation.md#correlated-tool-presentation) run in Node; Web consumes inert output, and history and model input stay original. Terminal-only `api.registerToolOutputView` does not control Web. |
| Custom interactive UI | If `context.requestTerminalComponent` is supplied, use a native `render`/`handleInput` component. A real TTY renders it in the terminal; Server executes it headlessly and Web presents the filtered frame in a **blocking dialog**. An installed package can add an isolated Web renderer for an inline tool card or floating command. For a nonblocking tab, use `context.openWebPanel` in a registered command. |

- **Tool questionnaire:** in the registered tool's `execute`, check for `context.requestInteraction`, await a `kind: 'custom'` request with the tool's signal, and handle cancellation separately from the answer. The [installed questionnaire example](../../../e2e/conversation-live.spec.ts) (`packaged_review`) returns the exact form values through the originating tool call. Use a standard tool result when the host does not supply the interaction.
- **Stateful command:** in the registered command handler, check for `context.requestTerminalComponent` and await the component result. Keep state in the factory's closure, call `requestRender` when input changes it and `complete` to return a value. The [installed command example](../../../e2e/interaction-live-boundary.spec.ts) (`component-proof`) shows this on an idle saved conversation, without starting a model run. Reopening the browser view can restore a current frame, not recreate a retired component.

Use the [native host map](../../ai/topics/extensions/native-extension-contract.md#imports-results-and-ui-by-host) for the full CLI/Print/JSON/RPC/Web/SDK boundaries and the [terminal-component contract](../../ai/topics/extensions/terminal-components.md#headless-serverweb-adapter) for input, cancellation and ownership. An SDK can answer a tool questionnaire through its explicit runtime adapter; it has no built-in browser or terminal renderer.

## Custom Web cards and tabs

In an installed tool or command, pass `{ title, web: { entry: 'card.mjs' } }` to `context.requestTerminalComponent`. This invokes the same native factory; keep `render` and `handleInput` for TTY and fallback. Add `renderWeb()` to return bounded JSON state and `handleWebMessage(value)` to validate and handle a Web intent. Use the existing `requestRender` and `complete` callbacks. From a command, `await context.openWebPanel?.(factory, options)` opens a tab and reports whether it was admitted; it does not wait for Close or block the chat.

The [typed panel example](../../../e2e/fixtures/extension-panel-author.mts) imports only `@ai-harness/core` and shares one factory between the native fallback and Web panel. Ship `card.mjs` as one self-contained sibling of the extension entry, not as another entry under `aiHarness.extensions`. It exports `mount({ render })` and returns `update(state, theme)` plus optional synchronous `input(action, value)`. Return JSON from `input` to send it to the native component. A simple renderer:

```js
export function mount({ render }) {
  return {
    update(state) {
      render({ tag: 'section', children: [
        { tag: 'p', text: `Count: ${state.count}` },
        { tag: 'button', text: 'Increment', action: 'increment' },
      ] });
    },
    input(action) { return { action }; },
  };
}
```

Compose nested elements using `tag`, `children`, `text`, `label`, `value`, `disabled`, `action` and `layout: 'row' | 'grid'`. Text inputs and buttons generate named events. The module can run its own state logic and render at any time, but the worker has no DOM, host storage, credential access, external fetch or HTML injection. Pass only UI data, not secrets, in Web state. Prefer the standard native form when it is sufficient. A refresh restores only the same active server component; Close, trust withdrawal or extension reload retires it. See the [complete installed example](../../../e2e/conversation-live.spec.ts) (`web_review`, `web-float`, `web-panel`).

## Loading and Atomic Reload

Extensions come from three sources:

1. global directory `~/.ai-harness/extensions/`;
2. project directory `<project>/.ai-harness/extensions/` (only in an approved workspace);
3. active packages/plugins installed via npm, Git or local path.

The server builds an **atomic generation**: it discovers all active extensions, imports them via the bounded loader (`ExtensionModuleLoader`), then replaces the previous generation in a single operation. On an error in the same workspace, the previous generation remains active and no handler from the partial candidate is committed.

Server reload can be triggered from:
- the **Settings → Plugins and packages** page;
- `POST /api/agent/reload` with `cwd`/`projectId` in the body;
- `POST /api/plugins/reload` with `sessionId` in the body to resolve a specific workspace.

The CLI command `/reload` refreshes its supported settings/resources in the CLI process; it does not notify the Web server. RPC and Web have different [reload scopes](../../users/en/operations.md#6-models-settings-and-reload-scope).

A workspace change immediately invalidates handlers of the old project and removes its resources before restoring those of the new one.

## Widgets, Notices and Interactive Requests

### Interaction Types

An extension can publish:

| Type | Description |
|---|---|
| **Text widget** | Static display in a collapsible panel (e.g., provider status) |
| **Notice** | Non-blocking message in the global status center (`StatusCenter`) |
| **Confirm interaction** | Dialog with Yes/No buttons keyboard-trapped |
| **Input interaction** | Text field with validation and structured return |
| **Select interaction** | Dropdown menu with predefined options |
| **Editor interaction** | Multi-line input area for longer instructions |
| **Custom interaction** | Declarative form: text fields, selection, checkbox and buttons |

### Lifecycle

```text
1. Active extension → AgentRuntime publishes an `extension.ui` event
2. Server stores the request in the active run snapshot
3. Event broadcast to browser via SSE
4. ChatView presents local loading/error, then lazily mounts the declarative form and its CSS
5. User responds or cancels (`POST /api/agent/sessions/:sessionId/interactions/:requestId`)
6. Server revalidates structured response before resolving extension
7. If tab not visible, a Web Push notification category "attention" is sent
```

**Important rules:**
- An interaction **always requires an active run**. Without a run, it is ignored.
- Custom forms remain declarative: no arbitrary HTML or direct DOM access.
- The structured response is revalidated by `AgentRuntime` before resolution.
- The mounted form owns its focus trap and ordinary Escape; return respects current view, newer focus and other modals rather than always restoring the previous control.

New extension-command notices published through the session API omit `runId` when the session's current run is `completed`, `failed` or `stopped`; while that run is active, correlation is retained. A run-bound `notify` callback captured from a tool context retains its original `runId`, even when called after that run terminates. This is an event-correlation contract, not a guarantee of browser notice presentation or new interaction admission.

Session title metadata does not define ChatView’s SSE subscription lifetime: canonical title refresh must not retire the stream or discard a valid notice. Existing attention/completion/failure notifications read the latest canonical title already in the browser store for the subscribed session at dispatch, falling back to `AiHarness` if absent or empty. Existing session/cwd replacement and view unmount still cancel owned transport; this does not add full-address SSE epochs or complete browser queue/attention delivery.

### Optional Form Loading and Focus

`ExtensionInteractionBoundary.tsx` remains eager; only a pending singular request imports `ExtensionInteractionDialog.tsx` and its stylesheet. Loading/error is nonmodal and translated, with Close/Cancel still available, while composer and Stop remain usable. Failed imports stay cached even after reopening. **Reload and retry** reloads the page, so copy unsent text first.

Request/schema or view replacement aborts the response transport and suppresses stale browser publication; it does not roll back a response already accepted by Server. The view tuple includes workspace ID/cwd, session, run and all route identity fields. Same-ID/kind compatible controls retain drafts and connected composition. Changed/removed controls reset. IME and legacy key-code 229 Enter/Escape remain native editing, not form acknowledgement/cancellation; ordinary post-composition Enter can submit once.

Initial focus is admitted before import completion and checked again on the renderer's first frame. Newer focus (even followed by blur), another modal, or the same request re-presented in a replacement route defeats admission. Return requires a current view, unchanged available fallback and no newer focus/modal. Coarse pointers avoid unsolicited editable focus, but guarded return to the composer remains possible after manual editing inside the form; external focus clears that editing intent.

`extension-interaction-dialog.test.ts` protects fields, inert text, CSS/transport/copy and draft projection. Production-preview `e2e/interaction-single-asset-load.spec.ts` exercises actual JS/CSS delay/refusal, reload and focus/IME/lifetime controls. `e2e/interaction-live-boundary.spec.ts` separately proves real extension/HTTP validation and response/cancel through the mock provider. Chromium touch emulation is not physical Android/iOS/Safari certification.

### Detached Host Queue Contract

The detached Core/Server host supports concurrent pending requests. The Web client presents the ordered head and waiting count, with restoration-aware attention and browser-local stale-reply/discovery guards. The form advances without an intermediate focus return. These guards do not prove backend Stop settlement, general delayed fork transactions or physical-device behavior.

- `requestInteraction(request)` returns an awaitable Promise. Detached hosts additionally issue readonly `id`, `update(replacement)` and `close()` controls; other adapters may omit them. Retain the returned handle: knowing an ID alone gives no update/close authority.
- `update` fully replaces display/schema without changing ID, admission order, creation time, original AbortSignal or deadline. Omitted display fields are removed. The next response is checked against the latest schema.
- Responses, close, abort and timeout settle once. Retired/settled controls return `false`. No active run yields `{cancelled: true}`.
- Per run: 16 pending requests, 128,000 UTF-8 JSON bytes per normalized request and 512,000 aggregate bytes. Admission/updates exceeding these bounds throw `409 EXTENSION_INTERACTION_QUEUE_FULL` without replacing prior state. Normalization retains existing field/string limits and secret redaction.
- An optional timeout must be finite, nonnegative and at most 2,147,483,647 ms; invalid values throw `400 INVALID_EXTENSION_INTERACTION_TIMEOUT`. Signals and timeouts never enter reconnect snapshots.
- `extensionRequests` carries complete admission-order reconnect state; `extensionRequest` remains the first entry. Events carry only the changed request or closed ID. HTTP response/cancel stays bound to session/request IDs; stale, foreign or repeated responses return 404.
- Stop, settlement, successful executable/tool-generation commits and failed-workspace safety clearing cancel requests and revoke old requesters. Passive reads and failed same-workspace candidates preserve the current generation. Server binds command requesters before session/trust awaits.

These are in-memory requests, not crash-durable dialogs or concurrent CLI/RPC UI parity. The inherited completed-run registry is not newly bounded. Stop acknowledgement is not durable settlement: interrupted-tool accounting still persists before terminal replay.

## Generic tool progress: current contract

The current detached Web adapter presents host-issued bounded v1 progress with reconnect restoration, lazy optional assets and inert output. `e2e/tool-progress.spec.ts` is a complete 24-case configuration, independently admitted as part of the current nine-configuration browser coverage. This does not add crash-durable running progress or actual-settled accounting. Use the [reply/progress guide](../../users/en/web-replies.md) and [architecture decisions](./architecture-decisions.md) for current ownership and limits.

### Historical development checkpoint — not current acceptance

The following WIP observations are retained as history. Their original failures remain failed; later complete passing configurations do not erase or diagnose them. The old statement that the feature was not browser-qualified describes that checkpoint, not the current product.

`ToolProgressBoundary`, `ToolProgressCard` and `tool-progress-state.ts` preserve a work-in-progress browser adapter for host-issued v1 progress. Text/details are inert and bounded; custom progress does not replace the specialized code-mode card or acquire invocation, usage or store authority.

This delivery is **not browser-qualified**. Docker compilation/build/lint and all 1,917 unit plus five Node tests pass. The complete real-extension `e2e/tool-progress.spec.ts` has 13 failures/one pass in development and 14 failures against built preview, using explicit `node --no-maglev`, one worker and zero retries. Terminal display/reload, readiness catch-up, lazy assets and proposed captures remain unresolved. The 24 progress PNGs are provisional test expectations, not validated product baselines. No snapshots or assertions were weakened; no audit criterion is closed by this WIP checkpoint.

## Security and Loader Limits

The extension loader applies the following discovery safeguards, but it does not isolate loaded code in a sandbox:

| Limit | Value |
|---|---|
| Maximum module size | 5 MiB |
| Symbolic links | Systematically refused |
| Injected HTML/DOM | Forbidden (widgets = text only) |
| `dangerouslySetInnerHTML` access | Never used for widgets/interactions |

Project resources remain hidden and inactive until the workspace is explicitly approved via `/trust`. Any activated module is nevertheless trusted Node code executed in the server process.

## Administration via Settings

The **Settings → Plugins and packages** page allows:

1. Inventory of extensions by package (name, version, status);
2. Activation/deactivation of each package without uninstallation;
3. Atomic reload of resources linked to a specific session;
4. Diagnostics on loading failures.

Under authentication, mutations require the `packages` admin capability. The catalog transmitted to the browser contains only cleaned metadata: no code, instructions or credentials.

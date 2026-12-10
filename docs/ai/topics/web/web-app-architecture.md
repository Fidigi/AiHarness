# Web Application Architecture

> **Navigation:** See [`project-map.md`](../../project-map.md) for repository boundaries and Docker validation.

## Focused Reading

Load only the subtopic relevant to the change; the original sections are preserved in these files.

| Topic | Scope |
|---|---|
| [Design System and Minimalist UI](./design-system.md) | Visual hierarchy, semantic themes, accessible icon-led controls and responsive design conventions |
| [View And Settings Lifetimes](./view-and-settings-lifetimes.md) | Owns Web history/editing, workspace and terminal boundaries, mobile layout, rendering and scoped Settings presentation |
| [Build And Reconstruction](./build-and-reconstruction.md) | Owns Web PWA/push/localization, build constraints, detached reconstruction and the shared browser test inventory |

## Overview

`@ai-harness/web` is a React/Vite client. Express remains authoritative for persisted sessions, workspaces, credentials, tools, and running agents; the browser owns drafts, bounded caches, preferences, viewport state, and declarative rendering.

HTTP and streaming contracts are defined in [`server-api.md`](../server/server-api.md). Session IDs, windows, dates, and reconciliation follow [`sessions.md`](../sessions/sessions.md).

## Main Entry Points

| File | Responsibility |
|---|---|
| `packages/web/src/index.tsx` | React root, urgent declarative router identity, `I18nProvider`, global styles and service worker bootstrap |
| `packages/web/src/App.tsx` | Auth bootstrap, route/deep-link restoration, top-level data hydration and Sidebar-local Suspense ownership |
| `packages/web/src/store/session-store.ts` | Sessions, windows, drafts, runs, catalogues and bounded workspace cache |
| `packages/web/src/store/preferences.ts` | Versioned appearance, send-key, layout, notification, panel and keybinding state |
| `packages/web/src/services/api.ts`, `packages/web/src/services/mcp-api.ts` | Credential-aware fetch, REST/SSE contracts, workspace creation/file-manager/force-retry operations, and Settings-lazy MCP one-shot Test, explicit OAuth status/start/poll/paste/cancel/logout, import/replacement preview, persistence and local mutation requests |
| `packages/web/src/components/{ChatView,SelectionActions}.tsx` | Detached runs/history/composer/queues/reconciliation; optional selection actions own cloned ranges and private view/session/workspace scope, remeasure coalesced scroll/layout observations, validate fresh store identity before quoting and dispose listeners/frames without focus mutation |
| `packages/web/src/components/{ExtensionInteractionBoundary,ExtensionInteractionDialog}.tsx` | Ordered pending-head form, waiting count, own lazy CSS and guarded response/focus/IME lifetimes |
| `packages/web/src/components/{Sidebar,WorkspacePanel,WorkspacePanelBoundary,TerminalPanel}.tsx` | Lazy navigation, locally admitted optional file-pane JS/CSS, unchanged files/Git and PTY surfaces |
| `packages/web/src/components/SettingsView.tsx`, `packages/web/src/components/settings-navigation.ts`, `packages/web/src/store/{settings-navigation,use-settings-scope,workspace-refresh}.ts` | Lazy category-modal Settings route, stable scroll/presentation owner with id/cwd/both-trust-keyed business body, bounded category/section/scope metadata, canonical catalogue withdrawal and guarded fresh focus return; layout ownership/cleanup with passive-ready alignment before deferred update work; mutation-scoped live-control geometry |
| `packages/web/src/services/escape-stack.ts`, `packages/web/src/hooks/{useEscapeLayer,useFocusTrap}.ts` | Ephemeral capture-phase key ownership and guarded modal focus; no execution or workspace authority |
| `packages/web/src/components/{McpSettings,McpImportPreview}.tsx` | Redacted global/project MCP groups and explicit Test reports, paste preview, field/reference completion, scope/confirmation-gated atomic import or replacement, trust lock, row/group activation, per-server exposure, confirmed removal, temporary undo and file diagnostics |
| `packages/web/src/components/PluginSettings.tsx` | Contextual project/global package list/detail, individual and filtered one-request group activation, partial-result and reload-pending feedback |

## State Boundaries

| State | Authority and storage |
|---|---|
| Persisted sessions/messages | Server JSONL; browser keeps indexed windows only |
| `draft:*` conversation | Browser until first `POST /api/agent/runs`; synchronous `createSession` returns its created ID as a local operation receipt, without changing publication/storage |
| Workspace cache | Per-tab `sessionStorage`, schema v2, 2 MiB and bounded entries |
| Sidebar organisation | Server `<data-dir>/sidebar-state.json`, opaque revisions; independent family pin/archive and ordered project names, never JSONL or browser storage |
| Workspace selection | `localStorage` key `ai-harness-workspaces-v1`, canonical current cwd and at most eight recent descriptors; no cached trust authority |
| Scroll restoration | Separate per-workspace map, 24 entries and 24-hour expiry |
| Preferences | `localStorage`, schema v4 with v1/v2/v3 migration, validated Enter or Mod+Enter send mode and cross-tab updates; separate `ai-harness-settings-navigation-v1` stores 17 whitelisted sections, optional same-category last-section choices for seven categories, fresh group/row IDs and five scope controls per exact canonical cwd/null, at most 24 contexts/65,536 code units, identifiers 4,096/cwd 8,192 code units; no configuration/drafts/trust/results |
| MCP detail selection | Separate `ai-harness-mcp-selection-v1` local preference; at most 24 canonical cwd/no-project contexts under 65,536 code units; workspace/scope/name only, never configuration, trust, Test or OAuth data |
| Side views | Per-tab open, selected and closed-ID hints address one canonical cwd/parent. Only listed members can be opened; an unavailable explicit link has no fallback editor. Draft text is separate, keyed by cwd/parent/side. Closing a tab or pane does not delete the side or stop its detached run. |
| PTY tabs | Bounded per-tab v1 workspace metadata, never process/trust authority; Server owns processes and native UTF-8 byte replay; expired saved IDs require explicit replacement |
| Credentials | Provider secrets stay server-side; auth uses HttpOnly cookie or legacy per-tab bearer, never workspace cache/preferences |

Unsent follow-ups on saved conversations and new local drafts share the existing three-input-owner budget; a saved follow-up is restored only against its tab's exact checkout and cached session ID. Choosing a recovery destination never moves that input. The cache favors draft text over binary previews, strips provider keys, and discards/reconciles remote windows when the server revision changes.

Persisted Sidebar/search rows use real `SessionLink` anchors (`components/session-links.tsx`); drafts/actions remain buttons. `sessionLinkTo`/`projectLinkTo` encode only explicit identity/cwd/message fields, never copied auth/search/hash data. Ctrl/Cmd/middle/new-tab retain browser defaults; only unmodified plain activation closes mobile navigation. `Sidebar.onSessionContextMenu` receives the actual anchor event plus readonly sessionId/cwd/rendered href, without implicit API calls or default prevention. Explicit conversation/project tab actions use isolated native links. `services/navigation-base.ts` admits only a safe same-origin Vite base path into BrowserRouter; missing requested sessions remain unavailable rather than opening a different conversation. Preserve native anchor typography/contrast and the unchanged old visual controls.

The root `createBrowserRouter` uses one splat route containing the original `App`/descendant routes and basename. `RouterProvider useTransitions={false}` keeps location updates urgent alongside the synchronous Zustand workspace/session store. The router dependency has a static eager chunk, not a delayed App bootstrap; unchanged entry and aggregate-eager budgets both apply. A canonical browser URL must not leave the previous React route epoch available for a file intent that a delayed navigation commit then retires. Keep the pane's complete workspace/cwd/session/navigation key and true-navigation cancellation; do not repair the writer by replaying across scopes.

The project library groups display metadata, not operations. `CheckoutRows` mounts at most 40 rows per expanded checkout. Deep links reveal the selected window; paging does not navigate or load another transcript. A new selection reopens its current group, while Retry library page preserves previously loaded rows. Group New, search and session links address the destination checkout's canonical cwd. With local text or attachments, foreign checkout links open in another tab to preserve the source draft. From a new trusted Git draft, the composer can reveal the existing checkout selector: only explicit checkout selection/creation hands off that draft. Ordinary workspace selection keeps the previous workspace's draft cache separate. The family menu distinguishes the main conversation, parent-validated side links and profiled child runs; opening a link is not a new dispatch. A trusted parent's **View in panel** reads a bounded snapshot of the child's journal with `expectedCwd` and `expectedParentId` on each page. `ChildHistoryPanel` shares the side-pane location without mounting a second editor or changing the parent route. Closing it restores the prior side view and its independently stored draft. Family navigation marks the main route separately from the child preview or the side tab which the pane actually selected after membership validation; an unopened or missing target is not marked current. The open family menu shows active runs on their exact main/side members using the existing checkout run store, independently of selection or unread/attention. Escape in a focused side pane retires that view and restores focus to the parent composer without stopping either run; menus, modals and composition retain higher-priority ownership. Closing a tab focuses the next selected tab, or New side chat without activating it if none remains open. If `side=` changes, the one-shot handoff waits for exact route and membership validation without reusing the retiring view or overriding newer focus. The full-screen phone side pane follows the main chat's measured visual viewport while the keyboard is detected; it owns no additional viewport listeners. The side reader replaces one bounded history window at a time with Earlier/Latest and exact anchored reads, while the side editor and detached stream stay mounted. The composer names the exact observed run's top-level tools from its existing snapshot and event cursor, without showing arguments or enabling dispatch. Earlier/anchor reads carry the exact side ID, checkout and side-parent identity; a refused history page does not substitute the tail until Latest is chosen. When a loaded tool message has a matching saved truncated result with complete text, the side reader reuses the process disclosure for preview, expansion, exact copy and download without a file-opening callback or new dispatch.

`SessionRowMenu` is presentation shared by local and foreign conversation rows. It reveals a clipped row title on opening. A foreign summary offers only native links into its exact checkout; if the source has unsent input it offers only the isolated tab. Rename, generated title, journal copy and deletion remain on the destination's admitted active-checkout row. Opening More does not hydrate a session or authorize a write.

## Durable Sidebar Organisation

Sidebar's **Organise navigation** disclosure exposes family selection (at most 100 unique families), bulk Pin/Unpin/Archive/Unarchive, Include archived, explicit Refresh and short-lived Undo. **Organise this family** on a saved active-checkout row replaces the previous selection with that single family and focuses the organisation disclosure without writing. Fork rows share their family's checkbox/pin/archive state; independent clones do not. Only an explicit organisation action commits the change. Pins sort first while preserving existing relative order. Archive does not delete or stop anything: the entire family stays visible when any loaded member is selected, needs attention or has a nonterminal run. Drafts always remain visible/local. Search and deep links still reach archived history. Terminal completed/failed/stopped runs alone do not force visibility; unread alone is not an attention request.

**Organise projects** supplies native project anchors, up/down buttons and bounded display-name edit/reset. Persisted project order/names precede this browser's current/recent workspace fallback; names never replace canonical cwd in URLs/operations. Plain project/session activation closes mobile navigation, while modifier/new-tab behavior remains native. Standard buttons, checkboxes, disclosure and form semantics support Tab/Space/Enter, the existing modal Escape/focus trap, and coarse-pointer targets. Selection resets on workspace or remote revision changes.

`hooks/useSidebarOrganisation.ts` reads when navigation is active, on window focus, every 15 seconds while visible and on explicit refresh. It does not write local storage. Revision checks refuse stale updates; conflict, undo expiry and uncertain transport reread canonically without replay. Busy/failed initial reads disable mutations, and navigation inactivity/unmount aborts transport and late publication without claiming rollback of an admitted write. Undo is offered only for the last acknowledged mutation and withdrawn on an observed foreign revision. An expired token produces explicit feedback, not success. State is shared by all authorized browsers of this server, not a new user-isolation boundary.

A lazy `SessionRead` observer acknowledges only a canonical persisted tail article in the visible conversation viewport after run settlement. Background tabs, historical windows, drafts and partial output do not send acknowledgements. Authenticated browsers reconcile their existing local unread run indicators at sidebar refresh only when the shared receipt covers the exact Server epoch and terminal sequence. Reading a different session, a stale response, or a receipt for an earlier sequence cannot clear a newer indicator. Failure/attention remains local and is not acknowledged remotely.

See [storage/API/limits](../server/workspace-and-transport.md#independent-sidebar-organisation). Existing links/copies/search and unread/attention fixtures are retained; `components/sidebar-organisation.test.ts` adds family/run/archive predicates, and `e2e/sidebar-organisation-live.spec.ts` traverses the actual emitted Server and Web bundle with two browser contexts, journal-byte checks, keyboard/mobile navigation and Light/Dark desktop/mobile captures. These are native Chromium controls, not physical Safari/mobile certification.

## Detached Conversation Flow

```text
local draft -> effective configuration -> POST /api/agent/runs
  -> server persists user message and returns run/session IDs
  -> GET session state, then SSE events after last sequence
  -> temporary assistant delta keyed by messageId
  -> terminal/tool events trigger canonical session resync
```

`ChatView` may render one temporary streamed assistant message. Text/reasoning/checkpoint strings accumulate in refs; at most one pending animation frame publishes the latest projection, not one React/store update per delta. Terminal or retired views cannot publish that frame. Terminal events replace it with canonical history without duplicates, including when polling observes the matching settlement before SSE. Reconnection restores run queues, retries, partial text, pending extension interaction, and sequence position. A browser `online` event retires the existing subscription and performs a fresh canonical read/replay, rather than waiting for the 120-second transport idle bound; it never starts, retries or stops server work.

Durable transcript publication is separate from run/queue setter admission. `canSyncCanonicalSession` requires a private session-bound canonical witness, current collection generation/epoch/workspace/active-session identity and a nonstale sequence. Same-run SSE advancement may retire the setter without invalidating that transcript; known terminal recovery never reopens an absent run. Readiness resets/gaps trigger a fresh guarded GET because readiness contains no messages. A foreign `run.started` is only a discovery hint: its payload/version is not consumed, and fresh canonical state must independently name that exact run. Only the matching terminal settlement can pass an already-terminal event fence. If canonical discovery has already acknowledged its version, that exact terminal frame still requests one guarded final read, without replaying phase/notification effects; duplicate frames are deduplicated separately. Browser `online` renews state/SSE projection, never Core execution or prompt submission. Stream strings publish through one pending animation frame. Failed admitted state publishes the same stable error-notice ID as live failure, including when failure precedes subscription.

Session title metadata is presentation data, not SSE lifetime identity: a canonical title refresh must not restart ChatView’s subscription or discard a valid notice. The three existing attention/completion/failure Notification sites read the latest canonical title already in the store for the subscribed session at dispatch, with `AiHarness` for an absent/empty title. Full-address replacement and unmount withdraw owned transport; a title refresh does not create an address generation.

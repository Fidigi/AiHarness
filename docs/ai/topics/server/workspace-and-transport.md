# Workspace And Transport

> **Navigation:** Read [project-map.md](../../project-map.md) first, then the [server-api overview](./server-api.md) for shared entry points and contracts.

## Overview

Owns on-demand usage, local rendering, sidebar/filesystem boundaries, detached transport, authentication and llama.cpp management. Historical evidence does not replace current-checkout validation.

## On-demand Provider Account Usage

`GET /api/provider-usage/connections` returns passive `{ provider, connection, label }` choices (including Codex, which might not have a usable grant). `POST /api/provider-usage/query` accepts only JSON `{ provider, connection, confirm: true }`. Both require the native `credentials` capability and Origin policy. Responses are `no-store`; provider failures return a projected `ready`, `unavailable` or `error` status rather than upstream diagnostics. There is no client-supplied URL, credential or header field.

The route borrows the exact stored server grant, checks the captured caller, grant and Server lifetime before egress and before publication, and drops results for replaced grants. At most eight concurrent queries per app; each makes one bounded GET to a fixed official destination, with no redirects or retries, a 15-second outbound deadline and a 64 KiB response limit. Request close retires the read; it cannot undo a supplier call already made. Only bounded numeric account fields and fixed display categories are projected. No upstream labels, bodies, exception text, refresh tokens or account IDs are returned. See [provider eligibility and presentation](../providers/native-policy-boundaries.md#on-demand-account-usage-in-web-settings).

## Local PlantUML Rendering

Authenticated `POST /api/diagrams/plantuml` uses the native `chat` capability and Origin policy. A `text/plain` source is limited to 32 KiB and 512 lines, one diagram, no preprocessor directives, no recognized credentials, and no caller-supplied URL, file or executable path. The route never initializes inference. It admits at most two renders concurrently (24 requests/minute per IP) and returns a `no-store` PNG or fixed error code, never engine diagnostics or reflected source.

The Docker artifacts ship pinned PlantUML and a fixed unprivileged Linux launcher. Landlock restricts reads to Java/Graphviz/fonts and specific system files; only the disposable private directory is writable. Seccomp denies network/named sockets and descriptor passing, with only anonymous local UNIX pairs needed by Java. Landlock and network controls must pass their checks; a missing renderer or unsupported kernel yields `503 PLANTUML_UNAVAILABLE`, with no unconfined or remote fallback. PlantUML also runs in `SANDBOX` profile. Request disconnect, host retirement, a five-second deadline and a one-MiB output cap retire the request-owned process group. The launcher also applies a 128 MiB Java heap and per-process CPU, address-space and file-size limits. The Server re-encodes a single raster of at most 2,048 × 2,048 pixels and returns `image/png`, `nosniff` and a sandboxed CSP. No journal or workspace access.

## Independent Sidebar Organisation

`GET /api/sessions/ui-state` returns native `{version:1, revision, families, projects, reads?}`. `POST` on the base path accepts exactly `{revision, change}` or `{revision, undoToken}`. These routes and `POST /api/sessions/ui-state/read` require the `sessions` capability, use the normal authentication/Origin policy and return `Cache-Control: no-store`. This is shared server-wide presentation, not per-account authorization or foreign file compatibility. The routes bypass credential initialization and never append/save a conversation.

Changes are `{kind:"families", ids, pinned?, archived?}`, `{kind:"project", cwd, name:string|null}` or `{kind:"move-project", cwd, before:string|null}`. At most 100 unique known family IDs are admitted atomically per request; native related forks use `branchId || id`, while independent clones remain separate. Project paths (including `before`) must resolve to allowed directories; a display name grants neither trust nor execution. Null resets the native name or moves to the end. Ordered project rows and optional names are stored independently of local workspace-selection memory.

`<data-dir>/sidebar-state.json` is bounded to 4 MiB, 10,000 family records and 256 projects; IDs/paths/names are bounded to 256/4,096/120 UTF-8 bytes, without C0/C1 controls. Stable single-link regular-file reads fail closed on malformed, oversized, linked or unreadable state. Writes use private mode 0600, fsync and atomic replacement under a cooperating-process lock. Malformed or unreadable state is never moved aside, reset or overwritten automatically. No conversation journal, active leaf, model context, running work or accounting is mutated.

On supported local Linux filesystems (ext2/3/4, XFS, Btrfs, tmpfs, overlayfs) with `/usr/bin/flock`, `sidebar-lock.ts` takes a nonblocking exclusive kernel lock on the held data directory descriptor. The kernel releases it when the last owning descriptor closes, including after process death. No age threshold, PID check or deletion is used for recovery. The private versioned `.lock` marker persists even when idle and prevents legacy writers from acquiring a different lock; do not delete it online. An empty, unknown, linked, damaged or unverifiable marker stays fail-closed. The writer checks its held parent and marker before publication. Unsupported environments retain the exclusive file protocol with offline operator recovery for a leftover lock. Quiesce all owners before inspecting, removing an ambiguous lock, or downgrading; do not infer compatibility across network filesystems or mixed versions.

Opaque revisions refuse stale writes with `409 sidebar-state-conflict`; a simultaneous writer may instead receive `409 sidebar-state-busy`. Success returns `{state, undoToken?}`. Undo snapshots stay only in server memory (100 entries/60 seconds), are single-use and require the exact post-mutation revision; restart, expiry or intervening mutation refuses undo without rolling back another client. Reads are always fresh. The browser rereads after uncertain transport/conflicts and does not replay writes. [Browser predicates and navigation](../web/web-app-architecture.md#durable-sidebar-organisation) distinguish archive intent from actionable visibility.

`POST /api/sessions/ui-state/read` accepts `{sessionId, cwd, messageId, epoch}` for the exact persisted session and canonical tail rendered by Web. The canonical agent transcript projection advertises the Server epoch; the server rechecks the live workspace/session/tail under the sidebar lock and captures its native session journal sequence. Old epochs or changed tails return `409 sidebar-read-changed`. The returned `{sessionId, messageId, epoch, sequence}` is a presentation receipt, not an inbound event cursor. An equivalent acknowledgement is idempotent; a receipt never covers a newer run or another epoch. Up to 4,000 latest session receipts fit under the same 4 MiB limit. Receipts persist across restart, never advance the organisation revision, and survive organisation undo. No journal/model/accounting or provider initialization follows the acknowledgement.

Owning tests: `packages/server/src/runtime/sidebar-state.test.ts`, `packages/server/src/api/sidebar-http.test.ts`; native two-browser/visual controls: `e2e/sidebar-organisation-live.spec.ts`. The HTTP owner also exercises a real separate process suspended under the lock, its death, and competing post-crash writers.

## Workspace Filesystem Invariants

`GET /api/workspaces/default` and `POST /api/workspaces/validate` share Core directory/allowed-root validation and return canonical `cwd` plus optional display-only `displayPath`; success and path-error responses are no-store, with fixed path-free error codes. A failed default never selects another root. With independently valid configured roots, startup remains available when the default is absent or disappears during bootstrap; it selects no optional executable generation until an explicit valid-cwd reload. Root initialization errors and unrelated failures still reject startup. The private data directory supplies global settings only, not a replacement workspace. Selection/reload does not grant project trust.

`GET /api/workspaces/browse` canonicalizes the directory through Core and returns at most 500 entries plus `truncated`. `POST /api/workspaces/browse` requires `workspace:write`, accepts exactly bounded `{ parent, name }`, and asks Core to create one direct child only. Separators, traversal names, control/format characters, escaping links, existing targets and unknown request keys are rejected with stable codes.

`GET /api/workspaces/file-manager` is a no-store availability probe. `POST` additionally requires `workspace:write`, accepts exactly `{ cwd }`, resolves that directory through `WorkspaceManager`, and launches only when both the HTTP Host and socket peer are loopback and the platform is macOS, Windows or Linux. Core passes one argument to a platform command without a shell, bounds startup, and allowlists desktop environment variables rather than inheriting provider/server secrets. Unsupported, remote, invalid-path and launch failures are explicit and do not expose process details.

`GET /api/workspaces/session-library?offset=0` is a no-store, metadata-only listing requiring both workspace read and session access. Each page inspects at most 64 session entries and 12 distinct checkout paths. Follow `next` even if a filtered page is empty. The canonical allowed cwd is the link destination, never the project ID. Only eligible, explicitly trusted Git checkout roots group by their allowed common directory's opaque ID. Missing allowed checkouts can still lead to read-only history; the catalogue never recreates them.

`GET /api/sessions/search` retains literal matching by default. Web requests `syntax=terms`: at most 12 distinct literal terms, double quotes for a phrase, body terms may be in different messages of one session, title matches require all terms in the title. A side hit searches only its own graph entries. `scope=project&cwd=...` and `scope=all` independently validate candidate checkouts, bound distinct resolutions to 32, and return exact destination/anchor metadata. A `truncated` response is not an exhaustive no-match result. These routes neither change trust nor start a run.

Main or Git-locked checkout removal is refused even on force (`409 main-worktree` / `409 locked-worktree`); an empty lock reason is still a lock. For eligible linked worktrees, removal first rejects local changes as `409 force-required`. The browser must obtain a second explicit confirmation and resend `force: true`; Core canonicalizes linked paths against the repository worktree inventory before invoking Git.

`GET /api/files/content` reads a stable file of at most 2 MiB in the trusted workspace. A UTF‑16 LE/BE BOM selects the byte order before the binary check; otherwise a NUL in the first 8,192 bytes marks the file binary. The text view decodes UTF‑8 or BOM-selected UTF‑16 and displays malformed sequences as `�`. This applies to the bounded text view only; no new executable HTML preview, encoding guess without a BOM, or change to raw download bytes and limits.

For files larger than 2 MiB and no larger than 64 MiB, `GET /api/files/source?cwd=...&path=...` reads up to 256 KiB and initializes a source cursor. Use the returned `cursor` and `nextOffset` as `cursor` and `after` for the next page. Each request uses normal file authorization and verifies the same stable file and parent identity. The stream decoder and credential redactor hold incomplete suffixes across pages; creating an arbitrary starting offset is not allowed. A retry of the most recent page is idempotent. A changed source, invalid continuation or expired/evicted cursor requires reopening (`409 FILE_SOURCE_CHANGED` for a mismatched read), never concatenating different file versions. These source pages do not feed document, media or HTML preview.

### Bounded file transfers

Native Web `POST /api/files/upload?cwd=...&path=...&collision=...` submits one `multipart/form-data` body with 1–20 binary `files` parts. Both each file and the aggregate may contain up to 100 MiB, with up to 1 MiB of multipart envelope and a separate 101 MiB wire-body ceiling. Enforce actual bytes for chunked requests too; these limits do not configure upstream proxies. The compatible JSON/base64 path still has its original 6 MiB per-file, 9 MiB aggregate and ordinary JSON body limits; it is not used for large uploads.

Require `files:write`, normal auth/Origin, and trusted workspace/descendant directory admission before multipart buffering. Only one upload batch is admitted in parallel; concurrent requests may receive 429. All files are bounded and checked for valid names, active credentials and initial collisions before any publication. `reject` is default; `rename` selects a free name, and only `overwrite` explicitly replaces a stable existing file. Recheck trust and the owned directory before publication. Cancellation retires uncommitted staging but cannot roll back an already-admitted link or rename; the batch is not a multi-file transaction for publication races. Keep private regular-file storage and the existing stable-file checks.

`GET /api/files/download` allows stable attachments up to 100 MiB and still refuses detected active credentials before sending bytes. Text/document preview stays at 2 MiB and progressive Source stays at 64 MiB. For files above 64 MiB through 100 MiB, the content metadata admits Download without starting a paged source read. No format preview or raw-byte rewriting is added.

### Bounded document preview

Authenticated `GET /api/files/preview?cwd=...&path=...` keeps normal project trust, stable-file/link checks, `no-store`, and the 2 MiB input limit. PDF remains an attachment consumed only by the Web canvas renderer. DOCX returns `{ kind: 'docx', text, blocks? }`, not HTML. `text` is the bounded, redacted main-document fallback; optional blocks project Word paragraph/heading styles, ordered or unordered list items, simple table rows, and embedded raster images. Unsupported structure, invalid optional data or an oversized rich projection cannot invalidate otherwise safe main text. Main-document errors still refuse with a fixed `FILE_PREVIEW_INVALID` or `FILE_PREVIEW_LIMIT` code.

Only selected in-memory ZIP members are inflated: at most 512 entries, 2 MiB combined inflation, 100:1 per-member ratio, 200,000 text units, XML depth 64 and 50,000 elements. Optional numbering/relationships are each bounded to 128 KiB and the structure to 1,024 units. Only internal main-part image relationships targeting fixed `word/media/` raster names are used. Up to eight PNG/JPEG references are admitted; checked raster input is bounded to 512 KiB and 4,194,304 pixels. Only single-frame PNG output re-encoded without source metadata, up to 1,200 px per axis and 256 KiB per image, is published (512 KiB aggregate base64; total preview body ≤2 MiB). Images with detected credential bytes are omitted; credential-redacted document text has no rich copy. Neither archives nor images are extracted on disk or fetched externally. No SVG, macros, Office objects, CSS, external relationships, markup or scripts reach the preview renderer. Ordinary raw download policy and bytes are unchanged.

For `.html` and `.htm`, the same trusted preview endpoint returns JSON `{ kind: 'html', nodes? }`. Decode through the native UTF-8/UTF-16 BOM policy, then parse a bounded source with parse5 in Node (no browser document or resource loader). Only fixed presentation tags and text are projected; all input attributes, active/interactive elements, scripts/styles, embedded content and foreign namespaces are excluded. Links are text, not actions. Bound parsing to 128 Ki UTF-16 code units and 2,048 elements, and projection to 2,048 visited nodes and depth 14. Omit `nodes` when parsing/projection exceeds a bound or decoded projected text would expose a detected credential. Web then uses its literal text snapshot; ordinary trust/HTTP failure stays an error. No iframe, DOM parsing, source/download rewrite, or change to the 2 MiB read and 64 MiB paged Source ceilings.

## Detached Agent Flow

```text
POST /api/agent/runs
  -> canonical trusted cwd + effective scoped configuration
  -> create/reuse session; source-aware extension user-input preflight
  -> handled: HTTP 200 with session/workspace, no run or user append
  -> otherwise register detached run and return HTTP 202
  -> Core rereads MCP config/trust and awaits eligible direct connections
  -> persist user input only if preparation was not stopped
  -> AgentRuntime continues provider/tool work
  -> GET /sessions/:sessionId/state?messageLimit=80
  -> GET /sessions/:sessionId/events?after=<sequence> (SSE)
```

`before:input` runs after canonical/trusted scope admission but before model policy, MCP, user append and run publication. Full text/image replacement is revalidated against ordinary request/media limits; handled replies are `{handled:true,session,workspace}` without a run. Existing lazy ingress credential initialization and explicit session-setting writes remain separate, unchanged behavior. The Web client discriminates this reply under its original view guards and clears consumed drafts/attachments without fabricated messages or runs. `/runs/:runId/queue` applies the same source/delivery-aware preflight, fences the exact current run across awaits, and returns200 with its actual unchanged snapshot plus `inputHandled:true` when consumed; ordinary enqueue remains202. This is not transport/header interception. See [input ownership](../extensions/host-control.md#source-aware-user-input-preflight).

The run applies/removes only declared session overrides. Provider/tool turns, MCP preparation/invocation, automatic compaction, queues, retries, extension interactions, and persistence share one AbortSignal and sequenced journal. Stopping during MCP preparation closes owned transports, including late startup cleanup, without persisting the unsent user input. Stop clears pending steer and follow-up entries and publishes empty queues before the terminal event. In Web, copying a pending message to the composer is a separate action; Stop neither changes the draft nor submits it. Interrupted tool results and completed nested usage are persisted before the journal's terminal stop event; cleanup never starts automatic compaction or another model request.

The HTTP Stop endpoint waits at most five seconds for durable settlement. If cleanup is still running, it returns a nonterminal snapshot so clients can continue consuming events. Pending dialogs are already cancelled and new queue entries are refused. Starting another run in that session returns `409 SESSION_BUSY` until cleanup settles. Repeated Stop during cleanup joins the same run. Core's immediate `stop()` cancellation acknowledgement is distinct from `wait()` and the authoritative state/replay snapshot.

Server resolves the agent retry count on admission from its settings directory and the trusted project's overlay. Effective `retry.enabled: false` disables agent retries even when a request supplies `maxRetries`. Otherwise explicit `maxRetries` (0–5) wins, followed by configured `retry.maxRetries` (0–10), then three retries (four total attempts). The normal Web composer omits the field. Admitted extension-originated idle runs use the same Server policy. This does not change backoff, retry eligibility, or the separate provider transport retry settings.

`PATCH /api/sessions/:id` can change `thinking` while an agent is active. Immediately before each provider/tool-loop turn and queued prompt, Core calls the host's `resolveThinking` policy on the latest session; Server reapplies the same session/project/global/environment precedence as startup. `thinking: null` restores inheritance, invalid levels fail without mutation, and `max` maps to the supported provider level `xhigh`. A request already in flight keeps its captured options; changing reasoning neither restarts nor stops the run and does not change its provider/model.

### New-session defaults

`PATCH /api/configuration/defaults` requires `configuration` capability and accepts exactly `{kind: "model", provider, model, projectId?}` or `{kind: "thinking", thinking, projectId?}`. It updates only those global keys and returns committed values, overridden key names and effective project/environment provenance; current session overrides and active runs are not changed. Thinking is one of off/minimal/low/medium/high/xhigh/max, never null or an unknown value. New runs may omit provider to inherit the effective default; environment provider policy remains authoritative. Scoped Settings saves only dirty fields, preserving independently edited defaults.

`ConfigurationStore` rereads bounded stable UTF-8 version-1 settings on every serialized mutation, refuses invalid/unreadable/linked files, stages a private fsynced atomic write, rechecks the source before publication and updates memory only after commit. Mutations serialize by pathname across service instances; a conflicting external writer causes refusal rather than stale overwrite. Missing files initialize normally; invalid files are never replaced with empty settings.

### Declarative interaction queue prerequisite

Core snapshots expose complete bounded admission-order `extensionRequests` plus the existing first-entry `extensionRequest`. `extension.ui` carries only the changed request or closed ID; reconnect state carries the full queue. HTTP response/cancel remains session/request-ID bound, validates the latest schema before settlement, and returns 404 for stale, foreign or already-settled IDs. This does not make an ID update/close authority; only Core-issued handle closures hold those capabilities.

Server captures command requesters before loading sessions or checking trust. Successful executable/tool-generation commits revoke them and cancel pending interactions, even while an old run remains active. Failed same-cwd candidates and passive reads do not revoke; a failed workspace switch performs safety clearing. Stop cancels requests immediately but durable tool accounting still precedes terminal replay. See [Core limits and handle semantics](../extensions/extensions.md#extension-contracts). The browser presents ordered heads/counts with guarded attention and reconnect; real concurrent approval/rebuild journeys complement the existing controlled queue matrix.

### Native headless component operations

Server explicitly enables Core `agent/terminal-component-host.ts` through `AgentRuntime`. `context.requestTerminalComponent` accepts an executable native Node factory, never browser code. A command can open UI on an idle trusted session with no model run/messages/usage; command HTTP disconnect/settlement and exact extension/hook lifetime own retirement. Model-tool components additionally bind run stop/settlement. Allowed-root/canonical cwd and saved trust are rechecked for request/input; reload, deletion and shutdown withdraw old authority. Existing declarative interactions retain active-run admission.

`GET /sessions/:sessionId/state` and SSE readiness include optional root `components` (separate from `run.extensionRequests`). Each cached frame has `{id, revision, cwd, title, output, columns, rows, createdAt}`. Reads do not invoke rendering. `extension.component` is a session-scoped changed-frame/resolved-ID delta with no artificial run ID; only its own per-component replacement key is coalescible. Factories and completion values never enter snapshots/events. Normal authentication, Origin and rate limits apply.

`POST /sessions/:sessionId/components/:componentId/input` accepts only `{revision, data?, keys?, cancelled?, columns?, rows?}`. `data` and `keys` are exclusive; a batch has at most16 native key strings/16,384 aggregate UTF-8 bytes. Inputs require the current head/revision/scope; stale/foreign IDs fail404/409, invalid data fails400 and trust/allowed-root refusal cannot execute a key callback. Safe cancellation remains ID-bound without requiring a current frame revision. Default viewport80×24 and resize20–500 columns/5–200 rows reuse native terminal bounds. Frames retain only redacted filtered SGR, cap output at16,384 bytes, and share existing interaction capacity (16 requests,128,000 bytes/record,512,000 bytes/session). Web bounded serial250-ms key batching avoids per-keystroke quota inflation; no429 retry or quota relaxation. See the [native component contract](../extensions/terminal-components.md#headless-serverweb-adapter).

### Extension-owned session sends and stop

Normal Server composition supplies optional `context.hostControl` to authenticated session commands and model tools. This is an owned Node capability, not a new public raw-runtime endpoint: native user/custom messages use ordinary effective policy, journal/queues/accounting and may start billable idle model work; quiet custom messages do not start a model. Command invocation retirement withdraws retained handles, not a run already admitted. Fresh saved trust/allowed-root/canonical session cwd, executable epoch, caller/owner and exact current run fence each operation. Stop cannot target a replacement. Exclusive provider-administration mode does not compose this authority. The existing command response transports plugin output; a refused host action returned by a plugin is not automatically an HTTP403. See the [detached-runtime binding](../extensions/host-control.md#detached-runtime-and-server-binding) for message ordering, limits, retirement and distinct HTTP/browser evidence. Native [RPC binding](../extensions/host-control.md#native-rpc-binding) has separate effects/qualification; native [CLI binding](../extensions/host-control.md#native-cli-binding) has its own emitted/installed boundaries. The existing emitted Server TypeScript direct-discovery scenario independently proves compiled command/control/queue/stop and cold custom-journal/token restoration; manifest/package discovery controls remain their original scope.

### Owned provider publication

Native `bindExtensionProviders` composes the admitted registry with a separate overlay map, retaining exact native credential/base objects. Explicit builtin overlays and late registration/removal publish current model metadata without a Server restart; no credential/default write or browser plugin callback follows. Model GETs read the captured owned catalogue, not extension factories/getters or implicit extension discovery; explicit refresh remains separate. HTTP model projections use credential redaction. Web refreshes the workspace-sequenced catalogue when its existing model input opens and uses only inert native datalist data. Ordinary authentication/effective selection policy remains authoritative. Source HTTP, actual emitted Server and real Chromium publication→selection→physical response→removal witnesses are separate in audit §69; generic synthetic coverage is not a claim about every OAuth/profile or wire hook. See [the native contract](../extensions/provider-hooks.md#registry-local-provider-overlays-and-live-publication).

### Current event contract

Events include run/message/tool/queue/retry/compaction/subagent and extension lifecycle records; SSE begins with `connection.ready`. Detached agent delivery alone enables bounded draining and selective queued progress/delta replacement. Complete checkpoints and authoritative compaction phase permit cold reconstruction; see [detached streams](../web/detached-streams.md) for exact limits, evidence and tests. Legacy channels remain fail-closed.

Underscore events such as `message_start`, `text_delta`, and `message_end` belong only to legacy chat compatibility.

`AgentEvent.runId` is optional. `AgentRuntime.publishSessionEvent` retains it for nonterminal current runs but omits it from JSON/SSE after `completed`, `failed` or `stopped`; extension-command `notify` uses this session-scoped path. A tool-context `notify` callback remains bound to its original run and retains that ID even after termination. Session IDs, sequence/replay semantics and redaction are unchanged; this is not new interaction admission or a browser presentation guarantee.

## Authentication and Authorization

- Without configured auth tokens, requests receive admin capabilities; non-loopback binding is still guarded by launcher policy.
- Bearer tokens or opaque `aih_session` HttpOnly cookies establish `user` or `admin` roles.
- User capabilities cover chat, sessions, workspace read, and file read; admin adds writes, terminals, configuration, credentials, and packages.
- Origin checks protect mutations and WebSocket upgrades.
- Route and login limiters are in-process; production replicas also need proxy-level limits.
- Safe errors hide unexpected server details.

See [`security.md`](../security/security.md) before changing credentials, capability guards, workspace paths, uploads, terminals, or package routes.

## llama.cpp Router Management

Set `AI_HARNESS_LLAMA_ROUTER_URL` at Server startup to explicitly grant control of an existing router at `127.0.0.1` or `::1` in the Server's network namespace. An optional `AI_HARNESS_LLAMA_ROUTER_KEY` supplies the router's Bearer key. The URL accepts only HTTP(S), an optional port, and the root or `/v1` path. Inference configuration does not grant router control. The Server does not start or install llama.cpp, follow redirects, or enable this API in exclusive provider-administration mode.

`GET /api/llama-router/connection` returns only whether the operator configured a router, without contacting it. `GET /api/llama-router/models` reads a bounded catalog and returns only model IDs, statuses and failure flags. Administrator `POST /api/llama-router/models/action` takes `{action:"load"|"unload", model, confirm:true}` under the mutation Origin policy. Server checks the current catalog before issuing the corresponding router command. It will not unload other models or retry a mutation. HTTP `202` confirms router acceptance, not that loading or unloading has finished; refresh the catalog for current state. A denied or disconnected caller cannot cause a pending preflight to dispatch; a command already issued to the router is not rolled back. Responses are no-store and exclude router credentials, paths and upstream error bodies.

When Server is not in offline mode, explicit administrator `POST /api/llama-router/hub/search` (`{query}`) and `/hub/details` (`{repository}`) use only the fixed Hugging Face HTTPS API, without redirects. An optional `AI_HARNESS_LLAMA_HF_TOKEN` is scoped to metadata; it never goes to the router. Browser credentials, URLs and raw filenames are not accepted. Search results are capped at 20 repositories; details only return recognized GGUF quantizations, optional shard-size sums and the access requirement. Requests have a 15-second deadline and 512 KiB response ceiling. Passive connection reads never query Hugging Face.

`POST /api/llama-router/downloads` accepts `{repository, quantization, confirm:true, confirmGated?}`. Server rechecks the offered quantization and exact model's absence, then delegates the transfer to the configured router (`POST /models`). It does not fetch GGUF bytes or delete files. The original authenticated caller gets one process-local operation receipt; `GET /models` reconciles it against current router state. `POST /downloads/:id/cancel` with `{confirm:true}` sends `/models/unload` only for that caller's exact observed in-progress download. Router state, not button press, establishes settlement; cancellation does not roll back an already completed download. One pending operation is tracked at a time and expires after two hours. Server restart, cookie revocation or expired ownership does not stop already admitted router I/O. A router shared with other clients remains the authority; these guards are not cross-client atomicity. Access-restricted downloads need separate authorization configured on the router itself.


## Common Changes

- Change a contract here only after inspecting its named implementation and colocated tests; use the [overview](./server-api.md) for shared entry points.
- For a cross-host change, follow the package boundaries in [project-map.md](../../project-map.md) and retain distinct CLI, HTTP and browser evidence.

## Associated Tests

Use the test paths named in the sections above and the [shared evidence inventory](./session-http.md#associated-tests). Historical counts do not replace running the relevant current tests.

## Related Domains

- [Domain overview](./server-api.md) — shared contracts and entry points.
- [Web architecture](../web/web-app-architecture.md) — related domain contracts and cross-package ownership.

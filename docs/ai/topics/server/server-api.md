# Server API and Transports

> **Navigation:** See [`project-map.md`](../../project-map.md) for repository boundaries and Docker validation.

## Focused Reading

Load only the subtopic relevant to the change; the original sections are preserved in these files.

| Topic | Scope |
|---|---|
| [Workspace And Transport](./workspace-and-transport.md) | Owns on-demand usage, local rendering, sidebar/filesystem boundaries, detached transport, authentication and llama.cpp management |
| [Resource Administration](./resource-administration.md) | Owns Server tool/sandbox settings, MCP configuration, package admission and grouped plugin/model/skill mutations |
| [Session Http](./session-http.md) | Owns session HTTP invariants and the shared Server boundary-test inventory |

## Overview

The Express server exposes authenticated REST and SSE, owns runtime services and persistence, and optionally serves the built Web bundle. Fixed session routes are declared before `/:id` routes, and domain routers are mounted under explicit `/api/*` prefixes. `createApp()` stays synchronous; `await start()` awaits the existing composition factory before binding a listener and rejects initialization failure or a generation retired during bootstrap. This is not a new initialization deadline: a non-cooperative factory can keep startup pending.

Cold credential admission remains lazy and authorization-gated. In-flight/successful initialization is shared; a failed promise is released only on its active matching runtime, preserving the failed request while allowing a later authorized HTTP request to re-admit. That request can re-run existing trusted bootstrap, including operator credential commands; there is no timer/internal retry or global Server offline mode. Built-in resolution borrows the host controller, so shutdown/replacement prevents late encrypted refresh publication.

The browser contract is summarized in [`web-app-architecture.md`](../web/web-app-architecture.md); session and event invariants live in [`sessions.md`](../sessions/sessions.md).

## Main Entry Points

| File | Responsibility |
|---|---|
| `packages/server/src/index.ts` | App composition, auth, sessions, sharing and static assets |
| `packages/server/src/runtime/services.ts` | Shared service construction, Core `McpSessionHost` injection, extension reload and bounded shutdown |
| `packages/server/src/api/agent-routes.ts` | Detached runs, queues, state/events, interactions, commands and compaction |
| `packages/server/src/api/mcp-routes.ts`, `packages/server/src/runtime/mcp-inventory-service.ts` | Canonical workspace adapter for Core's redacted MCP inventory, explicit bounded one-shot Test, non-mutating import/replacement preview and atomic local actions; owns capability/shape checks, explicit Core OAuth status/start/poll/paste/cancel/logout adapters, config-keyed Test plus persistent-runtime status decoration, shutdown and bounded opaque undo storage |
| `packages/server/src/api/{workspace-routes,workspace-file-manager}.ts` | Bounded workspace browsing/direct-child creation, Git worktree force classification, and loopback-only host file-manager policy |
| `packages/server/src/api/*-routes.ts` | Files, terminals, configuration, models, tools, packages and child agents |
| `packages/server/src/security/request-security.ts` | Auth context, capabilities, Origin checks, limits and safe errors |
| `packages/server/src/web-cli.ts` | Combined API/static production launcher |

## Route Families

| Prefix | Representative contracts |
|---|---|
| Public/auth | `GET /health`, `GET /share/:token`, `GET /api/auth/status`, `POST /api/auth/login|logout` |
| App status | `GET /api/app-update` with optional refresh query |
| Sessions | `GET|POST /api/sessions`; fixed `/tree`, `/search`; `GET|PATCH|DELETE /:id`; messages/info/export/share/fork/clone/auto-name |
| Agent | `POST /api/agent/runs`; `GET /runs/:runId`; stop/queue; `/sessions/:sessionId/state|events|compact|capabilities|extensions|commands|interactions|components/:componentId/input` |
| Workspaces/files | `/api/workspaces/default|validate|browse|file-manager|trust|worktrees`; `/api/files`, content/download/index/upload/watch and Git status/diff |
| Terminals | `/api/terminals` plus per-terminal events/input/resize/delete |
| Configuration | `/api/configuration` and legacy `/api/settings` alias; effective values include provenance; admin `PATCH /defaults` independently saves model/provider or thinking |
| Builtin credentials | Credentials-authorized `POST /api/config` accepts builtin type/key and optional endpoint/model; Vertex additionally accepts explicit `vertexAuthMode: 'api-key'|'bearer'`, persisted before mounting, with absence preserving old Bearer semantics |
| Models | `GET /api/models`; `PATCH /api/models/enabled` and `/enabled/batch` |
| Provider registry | `/api/provider-registry/auth`, OAuth flows, tests, custom providers and custom models; strict admin `POST /custom/:id/rename` accepts only `{ id, revision }`, OFF by default, with passive `GET /custom` capability metadata. See [restricted provider lifecycle](../providers/provider-lifecycle.md#custom-lifecycle-and-restricted-rename) for exclusions/recovery. [Copilot](../providers/subscription-providers.md) has a reserved administrator-only native device login at `POST /auth/github-copilot/oauth`, guarded encrypted publication, public-only poll/cancel metadata, lifetime-bound subscription composition and admin disconnect; Settings uses this path without sending grant/inference tokens to the browser. Independent [Codex](../providers/codex-server.md#codex-serversettings-host-integration) uses `POST /auth/openai-codex/oauth`, the fixed OpenAI JSON device issuer by default, account-bound encrypted credentials and dedicated CX composition. Explicit `{ method: 'browser' }` selects [PKCE/full-URL paste](../providers/codex-server.md#opt-in-serversettings-browser-pkce); admin `POST /auth/oauth/:flowId/redirect` accepts only `{ redirectUrl }` and waits for guarded publication, without a Server listener or implicit selection. It is not API-key OpenAI or real-account acceptance |
| MCP configuration | `GET /api/mcp` for global configuration; optional canonical `?cwd=` adds trust-gated project data and fresh volatile Test/runtime status; admin-only `POST /api/mcp/test` connects one fresh file entry once; `/preview` reparses paste without writing; `/actions` performs atomic import/replacement or local mutations. Agent runs use a separate Core-owned persistent host, not these administration routes |
| Tools/packages/resources | `/api/tools`; `/api/plugins` plus `PATCH /api/plugins/enabled`; `/api/skills`; `/api/push` |
| Child agents | settings; profile list/create/update/delete/duplicate; run list/start/get/stop/acknowledge under `/api/subagents` |
| Retired chat | `/api/chat`, `/stream`, `/compact`, `/ws`: authenticated HTTP404 `{error:"Not found"}`, no adapter/provider dispatch/inbound WebSocket upgrade (COMP-02) |

The [explicit stored Vertex mode](../providers/vertex-authentication.md#explicit-stored-vertex-cloud-key-provenance) is transport provenance, not a credential-file/profile authority. Invalid/null/non-Vertex modes fail400 before persistence; ordinary credential permission/Origin checks remain. Existing stored keys are not migrated or guessed from text. Settings applies its type-to-save choice only with a newly entered key; changing the selector alone does not retag a masked stored secret. Public metadata never returns the stored record/key.

`GET /api/sessions/:id/export` is a read, not a POST. The download remains JSON by default or Markdown with `format=markdown`. `inline=1&expectedCwd=<saved checkout>` serves a no-store, bounded, redacted HTML view of the saved transcript with inert message text and no scripts or external fetches. It uses the same protected export route, requires the exact saved checkout, and cannot be combined with a download format or inclusion of opaque continuations. Detached state and SSE are keyed by `sessionId`, while stop and queue mutations are keyed by `runId`. Child runs use `/api/subagents/runs`, not `/spawn` or a generic `/:id` route.

**Breaking transition, 2026-11-17 (COMP-02):** stateless chat/compact routes and inbound chat WebSocket transport are removed, without a compatibility adapter. Their old numeric-budget resolver, JSON sanitizers and HTTP/WebSocket framing helpers are removed with that surface. The normal API authentication, Origin and rate limits still precede fixed 404 rejection, which bypasses provider initialization. Canonical detached runs, session events and compaction retain their own trusted configuration, public-only summary projection, cancellation and admitted-write ownership. An accepted detached run does not become request-disconnect-owned. The removed Web transport preference is ignored; outbound Core provider WebSockets are a separate unchanged contract. Historical legacy-route receipts do not qualify current detached behavior.

Workspace descriptors returned by `default`, `validate` and worktree creation distinguish resource-sensitive `trusted` from `operationTrusted`. The latter is true only for a readable persisted allow decision and is the gate clients must use before agent, file, terminal or project-configuration operations; a fresh folder that currently has no trust-requiring resource can therefore be `trusted: true` while remaining `operationTrusted: false`.

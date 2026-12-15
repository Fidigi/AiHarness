# AI Agent Documentation — AiHarness

Read [`project-map.md`](./project-map.md) first for package ownership, runtime flows, repository authority and Docker validation. Load only the relevant domain afterward. Code/tests and current configuration take precedence over documentary descriptions or historical qualification notes.

## Files by Domain

Topics live in `topics/<theme>/<subject>.md`. Start with the shared domain overview, then load only the focused contracts required for the change. Folder ownership is thematic, not a mirror of package boundaries.

Line counts are measured context estimates, not completion or test-coverage claims.

Project-wide authority: [project-map.md](./project-map.md) (~817 lines).

### providers

Provider execution, physical model policy, credentials and issuer-specific hosts.

| Topic | File | Context load |
|---|---|---:|
| Anthropic | [anthropic.md](./topics/providers/anthropic.md) | ~184 lines |
| Azure | [azure.md](./topics/providers/azure.md) | ~54 lines |
| Bedrock Credentials | [bedrock-credentials.md](./topics/providers/bedrock-credentials.md) | ~158 lines |
| Bedrock | [bedrock.md](./topics/providers/bedrock.md) | ~68 lines |
| Codex CLI | [codex-cli.md](./topics/providers/codex-cli.md) | ~84 lines |
| Codex SDK | [codex-sdk.md](./topics/providers/codex-sdk.md) | ~80 lines |
| Codex Server | [codex-server.md](./topics/providers/codex-server.md) | ~108 lines |
| Configuration and Hosts | [configuration-and-hosts.md](./topics/providers/configuration-and-hosts.md) | ~66 lines |
| Copilot CLI | [copilot-cli.md](./topics/providers/copilot-cli.md) | ~84 lines |
| Copilot Server | [copilot-server.md](./topics/providers/copilot-server.md) | ~106 lines |
| Fireworks | [fireworks.md](./topics/providers/fireworks.md) | ~58 lines |
| Google / Vertex | [google-vertex.md](./topics/providers/google-vertex.md) | ~68 lines |
| Hosted Chat Providers | [hosted-chat-providers.md](./topics/providers/hosted-chat-providers.md) | ~164 lines |
| Image Preparation | [image-preparation.md](./topics/providers/image-preparation.md) | ~55 lines |
| Kimi Coding | [kimi-coding.md](./topics/providers/kimi-coding.md) | ~87 lines |
| Meta | [meta.md](./topics/providers/meta.md) | ~82 lines |
| MiniMax | [minimax.md](./topics/providers/minimax.md) | ~109 lines |
| Mistral | [mistral.md](./topics/providers/mistral.md) | ~64 lines |
| Model Dispatch Policies | [model-dispatch-policies.md](./topics/providers/model-dispatch-policies.md) | ~106 lines |
| Moonshot | [moonshot.md](./topics/providers/moonshot.md) | ~77 lines |
| Native Chat Providers | [native-chat-providers.md](./topics/providers/native-chat-providers.md) | ~124 lines |
| Native Policy Boundaries | [native-policy-boundaries.md](./topics/providers/native-policy-boundaries.md) | ~42 lines |
| OpenAI Responses | [openai-responses.md](./topics/providers/openai-responses.md) | ~172 lines |
| OpenCode | [opencode.md](./topics/providers/opencode.md) | ~108 lines |
| OpenRouter | [openrouter.md](./topics/providers/openrouter.md) | ~168 lines |
| Provider Lifecycle | [provider-lifecycle.md](./topics/providers/provider-lifecycle.md) | ~86 lines |
| Provider Scope and Native Configuration Map | [provider-matrix.md](./topics/providers/provider-matrix.md) | ~162 lines |
| Provider Tests | [provider-tests.md](./topics/providers/provider-tests.md) | ~109 lines |
| AI Providers and Models | [providers.md](./topics/providers/providers.md) | ~158 lines |
| Request Admission | [request-admission.md](./topics/providers/request-admission.md) | ~76 lines |
| Specialized Services | [specialized-services.md](./topics/providers/specialized-services.md) | ~150 lines |
| Subscription Providers | [subscription-providers.md](./topics/providers/subscription-providers.md) | ~90 lines |
| Vertex Authentication | [vertex-authentication.md](./topics/providers/vertex-authentication.md) | ~134 lines |
| xAI | [xai.md](./topics/providers/xai.md) | ~78 lines |

### sessions

Session journals, context projection, the public SDK and shared run lifecycle.

| Topic | File | Context load |
|---|---|---:|
| Persistence Flows | [persistence-flows.md](./topics/sessions/persistence-flows.md) | ~131 lines |
| Native Run Lifecycle | [run-lifecycle.md](./topics/sessions/run-lifecycle.md) | ~132 lines |
| Session Context Edits and Historical Loadouts | [session-context-state.md](./topics/sessions/session-context-state.md) | ~96 lines |
| Session Invariants | [session-invariants.md](./topics/sessions/session-invariants.md) | ~74 lines |
| Session SDK | [session-sdk.md](./topics/sessions/session-sdk.md) | ~104 lines |
| Sessions, Persistence, and Compaction | [sessions.md](./topics/sessions/sessions.md) | ~63 lines |

### extensions

Executable loading, scoped host effects, package adaptation and code mode.

| Topic | File | Context load |
|---|---|---:|
| Bounded QuickJS Code Mode | [codemode.md](./topics/extensions/codemode.md) | ~163 lines |
| Command And Presentation | [command-and-presentation.md](./topics/extensions/command-and-presentation.md) | ~128 lines |
| Events And Packages | [events-and-packages.md](./topics/extensions/events-and-packages.md) | ~106 lines |
| Owned Extension Host Selection | [extension-host-selection.md](./topics/extensions/extension-host-selection.md) | ~104 lines |
| Extension Safety | [extension-safety.md](./topics/extensions/extension-safety.md) | ~74 lines |
| Extensions and Plugin Packages | [extensions.md](./topics/extensions/extensions.md) | ~117 lines |
| Host Control | [host-control.md](./topics/extensions/host-control.md) | ~96 lines |
| Loading And Reload | [loading-and-reload.md](./topics/extensions/loading-and-reload.md) | ~121 lines |
| Native Extension and Embedding Contract v1 | [native-extension-contract.md](./topics/extensions/native-extension-contract.md) | ~134 lines |
| Provider Hooks | [provider-hooks.md](./topics/extensions/provider-hooks.md) | ~80 lines |
| Terminal Components | [terminal-components.md](./topics/extensions/terminal-components.md) | ~46 lines |

### cli

CLI startup, resource administration, automation protocols and terminal assets.

| Topic | File | Context load |
|---|---|---:|
| Automation Contracts | [automation-contracts.md](./topics/cli/automation-contracts.md) | ~86 lines |
| CLI Invocation Contract | [cli-invocation-contract.md](./topics/cli/cli-invocation-contract.md) | ~134 lines |
| CLI Interface | [cli-reference.md](./topics/cli/cli-reference.md) | ~188 lines |
| Native Configuration Editor Schemas | [editor-schemas.md](./topics/cli/editor-schemas.md) | ~83 lines |
| Resources And Settings | [resources-and-settings.md](./topics/cli/resources-and-settings.md) | ~133 lines |
| Startup And Authentication | [startup-and-authentication.md](./topics/cli/startup-and-authentication.md) | ~144 lines |
| Native terminal editor and settings contract | [terminal-contract.md](./topics/cli/terminal-contract.md) | ~152 lines |
| Terminal theme sources | [themes.md](./topics/cli/themes.md) | ~82 lines |

### server

HTTP and streaming boundaries, resource administration and child-agent hosting.

| Topic | File | Context load |
|---|---|---:|
| Child Agents | [child-agents.md](./topics/server/child-agents.md) | ~122 lines |
| Resource Administration | [resource-administration.md](./topics/server/resource-administration.md) | ~95 lines |
| Server API and Transports | [server-api.md](./topics/server/server-api.md) | ~62 lines |
| Session Http | [session-http.md](./topics/server/session-http.md) | ~88 lines |
| Workspace And Transport | [workspace-and-transport.md](./topics/server/workspace-and-transport.md) | ~162 lines |

### web

Minimalist visual design and accessible icons, browser state and view ownership, detached reconstruction and the separate static demo.

| Topic | File | Context load |
|---|---|---:|
| Build And Reconstruction | [build-and-reconstruction.md](./topics/web/build-and-reconstruction.md) | ~96 lines |
| Web Design System and Minimalist UI | [design-system.md](./topics/web/design-system.md) | ~109 lines |
| Detached Stream Reconstruction and Reply Evidence | [detached-streams.md](./topics/web/detached-streams.md) | ~98 lines |
| Static Demonstration | [static-demo.md](./topics/web/static-demo.md) | ~118 lines |
| View And Settings Lifetimes | [view-and-settings-lifetimes.md](./topics/web/view-and-settings-lifetimes.md) | ~150 lines |
| Web Application Architecture | [web-app-architecture.md](./topics/web/web-app-architecture.md) | ~86 lines |

### security

Cross-cutting trust, resource consent, secrets and execution boundaries.

| Topic | File | Context load |
|---|---|---:|
| Credentials And Execution | [credentials-and-execution.md](./topics/security/credentials-and-execution.md) | ~123 lines |
| Linked-Directory Consent | [linked-directories.md](./topics/security/linked-directories.md) | ~66 lines |
| Native Security Contract v1 | [native-security-contract.md](./topics/security/native-security-contract.md) | ~105 lines |
| Security and Trust Boundaries | [security.md](./topics/security/security.md) | ~122 lines |

## Task-Oriented Entry Points

Paths below are relative to the repository root. Pair the domain above with the relevant package/flow rows in the project map.

| Task | Start here |
|---|---|
| Provider implementation or metadata | `packages/core/src/providers/{index,model-catalog,provider-model-metadata}.ts`, `packages/core/src/types/index.ts`; inspect CLI runtime and Server catalogue/proxy separately |
| Subscription login or refresh | Core issuer/credential implementation; `packages/cli/src/cli/provider-auth-command.ts`, `packages/server/src/runtime/provider-oauth.ts`; distinguish storage label, issuer and inference authority |
| Sessions, copies or compaction | `packages/core/src/sessions/{session-manager,message-blocks,serialization,compaction-generation,compaction-preparation}.ts`; preserve raw journal versus model/export projections |
| SDK lifetime or store ownership | `packages/core/src/sdk/{agent-session,session-store,resource-loader}.ts`; no implicit executable/auth/MCP discovery |
| Run lifecycle or tool execution | `packages/core/src/agent/{runtime,tool-loop,provider-turn}.ts`; preserve physical settlement separately from cancellation acknowledgement |
| Owned extension host effects/activity | `packages/core/src/extensions/{host-control,host-selection,host-activity,host-context,input-hooks,shell-hooks,provider-transport-hooks}.ts`; inspect actual CLI/RPC/runtime composition and keep cached reads separate from actions/discovery |
| Extension loading or packages | `packages/core/src/extensions/{extension-registry,module-loader,module-manifest}.ts`, `packages/core/src/plugins/plugin-service.ts`; CLI/Server are host adapters |
| CLI syntax or standalone commands | `packages/cli/src/{index,commands/handler}.ts`, `packages/cli/src/cli/{provider-auth-command,export-command}.ts`; check both TUI help surfaces and installed goldens |
| Terminal editing/keybindings | `packages/cli/src/utils/{terminal-actions,keybinding-config,keybinding-source,keypress-gate,hotkey-view}.ts`, both input hosts and installed schema; keep passive browsing inert |
| HTTP/streaming contracts | `packages/server/src/index.ts`, `packages/server/src/api/`; update the matching `packages/web/src/services/api.ts` client and actual boundary tests |
| Web design, minimal chrome or icon controls | [Design system](./topics/web/design-system.md); Web `src/{themes,index,settings,workspace-panel}.css`, `components/{Icon,IconControlHints}.tsx`; retain accessible names, explicit consent and owning visual/keyboard tests |
| React view or optional asset lifetime | `packages/web/src/{App,index}.tsx`, `packages/web/src/components/`, `packages/web/src/store/`; preserve route/workspace/session identity and newer intent |
| Settings navigation/trust | Web `store/{settings-navigation,use-settings-scope,workspace-refresh}.ts`, `components/{SettingsView,settings-navigation,settings-categories}`; ready modal/category/General-panel ownership and preference memory grant no configuration authority |
| Localization | Web `src/i18n/`, `hooks/useI18n.tsx`, feature-local message modules; translate typed app codes, not arbitrary English API errors |
| MCP configuration/OAuth/hosting | Core `src/mcp/{config-inventory,registered-servers,session-host,resource-content,oauth,oauth-flow}.ts`, Server `api/mcp-routes.ts`, Web `McpSettings.tsx`; keep passive reads, Test and login distinct |
| Code mode/discovery | Core `src/tools/{codemode,codemode-worker,tool-search}.ts`, `src/config/codemode-limits.ts`, `src/providers/specialized-models.ts`; discovery never grants execution |
| Child agents | Server `src/runtime/{subagent-service,subagent-runtime}.ts`, `api/subagent-routes.ts`, Web `SubagentPanel.tsx`; reuse Core runtime and parent policy |
| Linked-directory consent | Core `src/security/linked-directory-*`, Server linked-directory service/routes; consent does not widen execution trust or allowed roots |
| Security | Core `src/security/`, Server `src/security/{request-security,credential-store}.ts`; recheck trust, capability, redaction and source lifetime |
| Static demo | `demo/`, `.github/workflows/demo-pages.yml`; validate with `bash demo/run-docker.sh`, independently of agent/backend tests |

## Documentation Maintenance

1. Read [`AGENTS.md`](./AGENTS.md) and [`acceptance/AGENTS.md`](./acceptance/AGENTS.md).
2. Select the relevant [workflow](./workflows/validate-document.md); verify claims against owning implementation and tests before editing.
3. Update the owning domain, not duplicated feature summaries in navigation.
4. Recalculate changed topic counts, run `make lint-docs` and `git diff --check`.
5. If runtime/build behavior changes, run the Docker validation required by the project map.

The [documentation audit from 2026-10-02](../audit/documentation/AUDIT-1.md) is a pinned historical snapshot, not a current inventory or a blanket guarantee that later documentation remains up to date. Historical test counts/failure receipts in technical topics do not replace validation of the current checkout; the retired comparison audit/evidence tree is no longer available in this tree.

## Human Documentation

Load these when the user requests human-documentation maintenance or the task requires its public contract.

| Audience/domain | French | English |
|---|---|---|
| User navigation | [Index](../users/fr/README.md) | [Index](../users/en/README.md) |
| User guide | [Guide](../users/fr/user-guide.md) | [Guide](../users/en/user-guide.md) |
| Operator runbook | [Operations](../users/fr/operations.md) | [Operations](../users/en/operations.md) |
| Containers | [Docker](../users/fr/containerization.md) | [Docker](../users/en/containerization.md) |
| Standalone authentication/export | [Commands](../users/fr/standalone-operations.md) | [Commands](../users/en/standalone-operations.md) |
| Terminal keybindings | [Keys](../users/fr/terminal-keybindings.md) | [Keys](../users/en/terminal-keybindings.md) |
| Contributor navigation | [Index](../contributors/fr/README.md) | [Index](../contributors/en/README.md) |
| Architecture | [Overview](../contributors/fr/architecture-overview.md) | [Overview](../contributors/en/architecture-overview.md) |
| Server architecture | [Server](../contributors/fr/server-architecture.md) | [Server](../contributors/en/server-architecture.md) |
| Web architecture | [Web](../contributors/fr/web-architecture.md) | [Web](../contributors/en/web-architecture.md) |
| CLI extensions | [Extensions](../contributors/fr/extensions-cli.md) | [Extensions](../contributors/en/extensions-cli.md) |
| Web extensions | [Extensions](../contributors/fr/extensions-web.md) | [Extensions](../contributors/en/extensions-web.md) |
| Public contracts and goldens | [Policy](../contributors/fr/public-contract-policy.md) | [Policy](../contributors/en/public-contract-policy.md) |
| Session SDK | [SDK](../contributors/fr/session-sdk.md) | [SDK](../contributors/en/session-sdk.md) |
| Localization | [i18n](../contributors/fr/i18n.md) | [i18n](../contributors/en/i18n.md) |

The user/contributor indexes also route to focused Settings, resource-batch, optional-pane, mobile and security guides. See the bilingual [screenshot inventory](../screenshots/README.md) for capture provenance and refresh instructions.

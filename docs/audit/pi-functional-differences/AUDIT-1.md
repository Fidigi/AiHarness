# Audit Report — Pi and Pi Web / AiHarness Functional Arbitration

> **Status: IN PROGRESS** (2026-11-27)
>
> Both comparison passes and focused plugin verification consolidated: 56 criteria, twenty bounded findings closed and 36 open. The user prioritizes native plugin impact parity and has approved the two tool-result metadata/error-policy changes in §12; the remaining eight native extension-effect families, including assembled authentication-header reading/mutation, are now approved (§60), with implementation/qualification still open.

## 1. Audit Reference

| Element | Value |
|---|---|
| Target observed | AiHarness Core/CLI/Server/Web versus `earendil-works/pi` and `agegr/pi-web`, confirmed by the user |
| Audited instance | Baseline AiHarness `b0797f5dc53b8e2ebe2fdb9fb180ff77f1d234ba`; §12 candidate additionally changes Core `extensions/{execution-hooks,extension-registry}.ts` and `agent/tool-loop.ts`, with owning test/declaration/host-fixture and documentation edits |
| Dirty-tree scope | Initially clean before the first pass; report/navigation and §11/§12 were subsequently committed in `00dd8691`, §13 in `9e9940b6`. §14 was subsequently committed in `ba0725be`. §15 was subsequently committed in `4e65c830`. §16 was subsequently committed in `e6fbd8ba`. §17 was subsequently committed in `99ff1620`. §18 was subsequently committed in `b4da11ac`. §19 was subsequently committed in `a1a32512`. §20 was subsequently committed in `f0e8742d`. §21 was subsequently committed in `f0245791`. §22 was subsequently committed in `1636c337`. §23 was subsequently committed in `f025e81c`. §24 was subsequently committed in `48f1b22a`. §25 was committed in `6a271c56`. §26 was committed in `37a8ef14`. PLG-04 arbitration was recorded in `e6cc729e`; selection in `54110afb`, manifest fallback in `30737bda`, explicit loader isolation in `8c4247af` and contribution layers in `979eb265`. §31 composes those primitives in the owning hosts with actual effects and closure evidence. §11 remains historical pre-change evidence |
| Audit date | 2026-11-23 |
| Internal origin | <https://github.com/Fidigi/AiHarness> |
| Pi source | <https://github.com/earendil-works/pi/tree/69a6993486acee850d14a4a1547daa4a167228ad>; coding-agent package version `1.6.0` |
| Pi Web source | <https://github.com/agegr/pi-web/tree/432366bd510c72ce7b678a6cb1220f9cac1ed56c>; package version `0.18.0`, exact coding-agent dependency `1.6.0` |
| Detailed references | Source register in §8, comparison matrix in §3, scoped API mapping in §9 |

**Objective:** Identify user-visible functional differences, distinguish missing functionality from native alternatives and deliberate boundaries, and enable an explicit integrate/adapt/defer/reject decision. The user's clarified direction is equivalent plugin impact through AiHarness-native APIs, not compatibility with Pi plugin code, imports or manifests. The approved §12 implementation is limited to tool-result metadata/accounting and best-effort result-hook errors; this work does not recover the retired comparison campaign.

### Method and limitations

- Compared source, configuration, focused upstream documentation and existing test owners. Fresh shallow upstream clones were inspected outside the checkout; no upstream code or installer was executed.
- `P`, `W` and `A` below mean the pinned Pi repository, pinned Pi Web repository and pinned AiHarness checkout. Relative evidence paths are anchored to these exact states, not floating default branches. The historical local Pi v1.6.0 checkout was not substituted for the fresh upstream snapshot.
- This is a **static functional inventory**, not side-by-side runtime certification, a full provider/model wire audit, exhaustive settings/extension-event/RPC compatibility, performance measurement, security penetration test or visual assessment. Existing test files identify coverage to reuse; only the focused native plugin commands explicitly recorded in §6 have fresh runtime credit.
- The initial source comparison used no personal credentials, real service calls, browser journeys or destructive host operations. Subsequent native tests and browser journeys run in Docker with disposable fixtures; their exact scope/results appear in §6 and the later receipts. No upstream test suite or real third-party plugin was executed. The first application-impact lot strengthened existing scenarios. The subsequent approved §12 lot modifies three Core implementation files and reuses/extends the owning tests and CLI/HTTP/public-declaration fixtures; no new scenario framework or live-account mode is added.
- `DONE` below closes only the explicitly bounded criterion with its recorded evidence, not whole-feature runtime equivalence. `ABSENT` means no dedicated native facility was found in the inspected owners, not proof that no extension could implement it. Status is separate from the recommendation; none of the latter is an accepted gap.
- Pi Web wraps Pi and shares its files/configuration; AiHarness is an independent platform. A dependency version match is not equality with the latest Pi commit, including Pi's later Responses replay fix.
- Both passes use the same pinned commits. The 26 broad criteria and 19 finer-grained criteria retain their IDs; detailed rows refine broad findings rather than adding 19 independent missing features. Shared-baseline DONE rows mean capability existence, not semantic equality.
- Distinguish confirmed source deltas, native policy alternatives, unverified lifecycle equivalence and confirmed non-gaps. Source line anchors in §8 are navigation aids; proposed checks describe future acceptance, not executed tests.
- Model reselection, manual-compaction prompt parking, extension-host event ordering and native Windows/emulator behavior still warrant dedicated comparisons; they are not silently classified as equivalent or absent.
- Re-audit after target evolution; keep original findings tied to these commits.

## 2. Result

| Status | Count | Details |
|---|---:|---|
| `DONE` | 20 | Six shared capabilities, two narrow non-gaps, eleven bounded native plugin package/impact criteria and executable terminal/headless UI verified |
| `PARTIAL` | 20 | Native foundations exist; specific semantic or verification gaps remain |
| `ABSENT` | 4 | Dedicated capability not found in inspected native owners |
| `TO BE DEFINED` | 12 | Product/security/capability scope arbitration required |
| `BLOCKED` | 0 | No audit-wide external blocker |
| `IN PROGRESS` | 0 | No criterion separately classified IN PROGRESS |
| `GAP ACCEPTED` | 0 | No final exclusion approved |
| **Total** | **56** | **35.7% closed: (20 + 0) / 56 × 100** |

This percentage is **not a functional parity score**. It measures closure of this report's deliberately bounded criteria, including unresolved decisions.

**Latest closure checkpoint — §44:** PLG-11 is DONE for the approved optional publisher-note lifecycle: four resource kinds, silent initial baseline, isolated highest-seen state, fresh-session CLI/condensation, explicit Web acknowledgement and numeric downgrade/future bounds. Actual emitted regular/fullscreen and print/JSON/RPC, authenticated source HTTP, copied emitted Core and real Chromium remain separate evidence. Final fifteen complete files241 PASS, workspace/parity types PASS and two Chromium cases/zero retries; failed attempts retain their original outcomes. All PLG-01–11 are DONE, not Pi ABI/store compatibility or universal renderer/OS certification. EXT-02 stays PARTIAL. Global: IN PROGRESS, 20/56 closed (35.7%), 36 open (20 PARTIAL, four ABSENT, 12 TO BE DEFINED).

**Latest implementation checkpoint — §44:** Private optional package-state watermarks use existing locks/atomic writes, never note bodies or catalogue fields. Passive status GET is distinct from silent initialization and receipt-bound acknowledgement. Both CLI hosts acknowledge only after filtered/redacted output and flush; resumed/forked/print/JSON/RPC paths stay silent. Web literal pre/details content has unread counts, cold reconstruction, explicit Mark as read and workspace/trust/lifetime guards. No AiHarness changelog authoring/generation/human review, automatic assets, telemetry or plugin browser code is introduced.

**Baseline reconciliation checkpoint — §45 (authority superseded by §60; later delivery through §69):** EXT-02 remains PARTIAL. The ten existing effect families are reconciled with native contracts and prior host receipts; five existing registry/MCP/virtual-model owner files45 PASS in Docker. Host-owned live session/run/message/selection control, transparent builtin/provider-wire interception, persistent render/editor/shortcut integration and immediate MCP activation require separate scope/policy decisions. These are not inferred absent from spelling differences, nor accepted exclusions. No product contract is changed in that reconciliation. The user subsequently approved first host-control option A; §46 delivers its Core ownership/admission primitive only, with actual host adapters still pending.

### Summary by Surface

| Surface | Done | Partial | Absent | To define | Blocked | In progress | Gap accepted | Total |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Terminal | 0 | 2 | 1 | 1 | 0 | 0 | 0 | 4 |
| Models and economics | 1 | 2 | 1 | 2 | 0 | 0 | 0 | 6 |
| Sessions | 0 | 2 | 1 | 1 | 0 | 0 | 0 | 4 |
| Extensions | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 2 |
| Operations and SDK | 0 | 4 | 0 | 2 | 0 | 0 | 0 | 6 |
| Web presentation and diagnostics | 0 | 2 | 1 | 2 | 0 | 0 | 0 | 5 |
| Shared baseline | 6 | 0 | 0 | 0 | 0 | 0 | 0 | 6 |
| Files and previews | 0 | 5 | 0 | 1 | 0 | 0 | 0 | 6 |
| Shared state and reconnect | 0 | 2 | 0 | 1 | 0 | 0 | 0 | 3 |
| Tool/configuration/resource contracts | 1 | 0 | 0 | 2 | 0 | 0 | 0 | 3 |
| Plugin package implementation | 11 | 0 | 0 | 0 | 0 | 0 | 0 | 11 |

## 3. Traceability by Surface

Each row states observed behavior, the bounded delta and evidence needed to close it. Source keys resolve through §8. Priority and effort are qualitative recommendations, not measured estimates or commitments.

### Terminal

| ID | Status | Pi / Pi Web versus AiHarness; evidence and completion criterion |
|---|---|---|
| TERM-01 | PARTIAL | Pi's fullscreen interaction includes selection/copy-on-select, mouse-wheel behavior, scrollbar and exit-transcript settings. AiHarness provides regular/fullscreen hosts, grapheme editing, bounded paste/history/undo, but explicitly marks these fullscreen settings unsupported. **Delta:** terminal interaction polish, not missing CLI. Sources P1/A1. Close after choosing a bounded subset and proving real PTY behavior, cleanup, draft retention and honest settings support. |
| TERM-02 | ABSENT | Pi negotiates Kitty keyboard/modifyOtherKeys and exposes inline-image/progress/link capabilities; AiHarness's native terminal contract excludes these protocols and inline Kitty/iTerm images. Sources P1/A1. Model image preparation and Web images do not fill this terminal gap. Close with an approved protocol subset, capability detection and fallback/escape-injection/PTY controls. |
| TERM-03 | PARTIAL | Pi `/tree` offers interactive ancestry navigation/filter settings; AiHarness has native session navigation commands but `treeFilterMode` and `doubleEscapeAction` are stored-only. Sources P1/P2/A1/A2. Close by documenting the chosen navigation interaction and verifying filter, busy-state and resume behavior; do not infer a tree browser from a command name. |
| TERM-04 | TO BE DEFINED | Pi supports terminal Mermaid/Markdown rendering settings and configurable layout/thinking display. AiHarness marks terminal `markdown`, `terminal`, `hideThinkingBlock` and layout settings unsupported; Web Mermaid already exists. Sources P1/A1/A7. Decide whether CLI rendering is worth maintaining; close through an explicit rejection or selected rendering features with inert text fallback and terminal tests. |

### Models and economics

| ID | Status | Pi / Pi Web versus AiHarness; evidence and completion criterion |
|---|---|---|
| MOD-01 | PARTIAL | Pi's built-in llama.cpp integration manages router model load/unload/download and Hugging Face selection; Pi Web has a llama integration. AiHarness `LocalProvider` provides compatible inference and bounded `/models` discovery, not that router-management workflow. Sources P3/W4/A3. Close with a separate trusted router API/UX decision and synthetic load/unload/download/cancel tests, or an accepted inference-only scope. |
| MOD-02 | ABSENT | Pi Web explicitly queries account quotas/balances/reset windows for selected providers. AiHarness has transcript token/cost/context accounting but no corresponding account-usage query facility found in provider routes/Settings. Sources W3/A4/A5. These are different data sources. Close with explicit provider allow-list, consent, fixed recipients, redacted server-only credential use and unavailable/stale/error UI; test with synthetic transports only. |
| MOD-03 | TO BE DEFINED | Pi includes Radius integration; AiHarness registry explicitly filters retired `radius` dialect metadata. Pi `/share` can choose Radius/gist; AiHarness uses its own temporary server share links. Sources P2/P4/A2/A3. Decide separately on gateway, identity and hosted sharing; a generic compatible provider is not native Radius support. Closure requires a documented trust/service decision, not restoring a retired dialect incidentally. |
| MOD-04 | PARTIAL | Both have extensive providers, reasoning, retries, virtual models, cache policies and multimodal handling. No exhaustive request/profile/account equivalence was executed here. One concrete default difference: Pi documents `cacheWarming: idle`; AiHarness falls back to `streaming` in provider-turn. Sources P1/P4/A3. Close only a selected provider/policy scope using captured synthetic requests, observed accounting and explicit defaults; do not open a blanket catalogue-count parity project. |

### Sessions

| ID | Status | Pi / Pi Web versus AiHarness; evidence and completion criterion |
|---|---|---|
| SES-01 | PARTIAL | Pi Web distinguishes an independent copied session from editing a branch inside the same file. AiHarness stages an edit, then forks before the selected user message into a related session on Send; also exposes independent clone/copy/navigation. Similar outcomes have different identity/history behavior. Sources W1/W2/A5. Close by choosing whether to preserve native semantics or add in-session editing, with busy-source, original-journal preservation, URL/search/accounting tests. |
| SES-02 | ABSENT | Pi Web `/side` creates a user-driven detour beside a running parent, hidden in its family, with inherited history, restricted tools and a right-panel chat. AiHarness has forks and model-dispatched child agents, but no dedicated side-chat relation/command found. Sources W2/A5/A8. Close with explicit relation/tool/accounting/search/delete policies and real parent-running/restart/browser tests; a child agent is not a user-driven side chat. |
| SES-03 | TO BE DEFINED | Pi and Pi Web share Pi JSONL/config/auth/resources. AiHarness uses native v2 journals, API 2 and native package/resource contracts; similar JSONL syntax is not shared-store interoperability. Sources W1/P2/A5/A6. Decide whether migration/import is needed. Close via a bounded read-only importer with fixtures, provenance and private-field policy, or explicit no-compatibility acceptance; never point both products at one writable store. |

### Extensions

| ID | Status | Pi / Pi Web versus AiHarness; evidence and completion criterion |
|---|---|---|
| EXT-01 | DONE | **Native executable component capability delivered.** §§38–42 implement the explicitly chosen native terminal component plus Node headless Web adaptation, not imported Pi components. Real regular/fullscreen and installed PTYs prove input/resize/paste/draft/disposal; authenticated HTTP/emitted Server and real browser prove idle zero-model UI, active model-tool UI, inert output, cold restoration and stale-input/reload/cancellation ownership. Sources P1/W5/A6/§42. Bounded terminal-line components are not arbitrary browser JS/React/DOM, a foreign renderer/overlay ABI, inline-image protocol or universal OS certification. |
| EXT-02 | PARTIAL | **Equivalent application impact through native APIs.** §45 reconciles the existing ten effect families with §§12–44 and distinguishes supported effects from host-control/registration gaps and unverified combinations. Public session journal mutation is not active-host message/queue/model/session control. §69 adds explicit registry-local builtin overlays/live catalogue and a caller-owned SDK graph while keeping the global builtin factory protected; its generic receipts do not close OAuth/auth/physical-wire combinations. Focused components do not imply persistent transcript/editor/shortcut integration. Pi Web explicitly cancels some Pi CLI session actions, so they are not claimed as missing Web behavior. Fresh five-file45-case registry/MCP/virtual subset passes. §§46–50 record approved option A's text-message/control subset, its owned Core primitive and actual detached-runtime/Server-Web, RPC and CLI sends/queues/current-run stop with distinct HTTP/browser/emitted Server/CLI/installed boundaries. §51 records the subsequent user approval of Pi/Pi Web active model/thinking/tool control and its Core/RPC effects; §52 adds Main CLI's live consumers and emitted/installed proof. §53 adds detached-runtime/normal Server-Web selection, physical consumers and distinct HTTP/emitted Server/real browser proof. §54 qualifies explicit admitted deferred-tool activation across the native hosts; §55 records remaining closure decisions. §56 preserves unloaded-router fallback and qualifies actual cross-provider identity/accounting; §57 refines input/shell and passive-state boundaries without granting new powers; §58 qualifies ordinary queued/image-tool combinations with approved selection, not rich extension messages. §59 qualifies selecting an already-admitted real MCP tool and fixes passive selection without an explicit model. §60 records the user's full remaining-scope approval, including authentication headers; §61 delivers explicit codemode promotion without changing search-only or host-only policy. §62 delivers explicit scoped MCP refresh without a fake model run, including actual post-load registration. §63 adds owned rich custom journal data/runtime-SDK preparation; §64 adds actual rich native host sends, queues, JSON and physical image delivery with distinct HTTP/emitted/installed/browser receipts, while persistent custom rendering and remaining combinations stay open. §65 adds actual passive scoped agent-idle/queue-count reads without model/MCP work, not complete catalogue/flag metadata. §66 adds Main/Web operator shell replacement operations with native bounds/retirement. §67 separately delivers native workspace RPC operator replacement with original tool pipeline and pending-versus-accepted lifetimes; §68 separately delivers source/image/handled user-input preflight across native adapters; lower-level already-admitted engines remain distinct. All §60 authority choices are approved; remaining effects and unqualified combinations stay open. No Pi import/store/ABI or blanket exclusion is implied. |

### Operations and SDK

| ID | Status | Pi / Pi Web versus AiHarness; evidence and completion criterion |
|---|---|---|
| RUN-01 | PARTIAL | Pi has installer/self-update facilities; Pi Web CLI adds `status`, `stop`, `open`, `update --check`. AiHarness Web launcher starts, opens the browser and handles signals, without that external running-instance command suite. Sources P2/W6/A9. Close after deciding service-manager versus native CLI ownership; selected commands need installed-bin, stale-process and privilege tests. In-app version information is not an updater. |
| RUN-02 | TO BE DEFINED | Pi documents install telemetry, optional analytics and paid-extra-usage warnings. AiHarness's CLI explicitly marks corresponding settings unsupported. Sources P1/A1. Treat privacy reporting and actionable billing warnings as separate choices: do not enable telemetry merely for parity. Close with an explicit outbound-data policy and tests or rejection; billing warnings need independent credential/account authority. |
| RUN-03 | PARTIAL | Pi SDK composes its configured runtime/resources; AiHarness public SDK deliberately requires explicit provider/trust/resource ownership and passive reads, with declarative Markdown resource loading. Sources P4/A6. Core loop functionality exists; configured startup/provider switching/discovery are not interchangeable SDK methods. Close only a named embedding use case with installed declaration/runtime and disposal tests, or accept explicit composition. |

### Web presentation and diagnostics

| ID | Status | Pi / Pi Web versus AiHarness; evidence and completion criterion |
|---|---|---|
| CHAT-01 | ABSENT | Pi Web provides PlantUML fences with per-source opt-in rendering via plantuml.com. AiHarness Markdown renderer handles Mermaid and ordinary code fences, with no PlantUML renderer found. Sources W7/A7. Close with local rendering or explicit external-disclosure consent, bounded input, sanitizer/CSP and stale-source browser tests; never silently upload diagram content. |
| PREF-01 | TO BE DEFINED | Pi Web offers English, Simplified and Traditional Chinese; AiHarness has English/French UI. Sources W1/A7. This is a locale-set difference, not absent internationalization. Decide from user demand; closure requires locale inventory, translations, fallback and layout/browser tests, or acceptance of EN/FR scope. |
| CHAT-02 | PARTIAL | Both expose context/system-prompt/tool information. AiHarness capabilities endpoint returns effective configured prompt, while run startup separately composes instructions; Pi Web has transcript-context inspection and an exact-prompt adapter. Sources W8/A4/A5. Do not claim either panel is a complete final wire capture. Close by defining configured versus composed versus post-hook/physical payload provenance, then verifying the promised snapshot without exposing secrets. |
| SEC-01 | TO BE DEFINED | Pi Web uses optional password/Basic Auth and shared Pi credential/config stores; AiHarness uses token/cookie access, capability gates, project trust and explicit encrypted credential persistence. Sources W1/W9/A10. Preserve native security requirements; no finding here establishes either product globally safer. Decide interoperability requirements without weakening encryption or accepting browser paths as authority. Close with a threat-modelled boundary decision and targeted negative controls. |

### Shared baseline — already present, not new integration proposals

`DONE` here means source confirms the named native capability exists, not identical semantics or a fresh runtime pass.

| ID | Status | Criterion and completion evidence |
|---|---|---|
| BASE-01 | DONE | Native conversation streaming, stop, steering/follow-up, history/search and persisted sessions exist; Pi/Pi Web also provide these workflows. A4/A5 versus W1/W8/P2. Do not create a duplicate chat/session engine to obtain them. Session identity and exact event equivalence remain outside this criterion. |
| BASE-02 | DONE | Native file browsing/upload, source/Markdown/image/audio/PDF/DOCX previews and Git inspection exist. A7 versus W1/W7. Differences in rendering fidelity and refresh timing need targeted user reports, not a claim that these features are missing. |
| BASE-03 | DONE | Native worktree list/create/delete has explicit routes and trust/capability checks. A8 versus W1/W4. Do not confuse sidebar styling differences with absent worktree management. |
| BASE-04 | DONE | Native MCP configuration/Test/OAuth/import/exposure and package/skill management exist. A6/A8 versus W4/W5. Binary file/import dialect and individual package compatibility are not included. |
| BASE-05 | DONE | Native child-agent profiles/runs/stop and Web monitoring exist. A8 versus W4. Pi README's minimal-core statement is not evidence that Pi Web lacks subagents: Pi Web contains its own subagent runtime. Dedicated side chats remain SES-02. |
| BASE-06 | DONE | Native PWA/offline shell, notifications and Push subscription APIs exist. A7/A8 versus W1/W9. Offline shell does not mean offline inference; device-specific delivery and browser visual parity were not verified. |

### Files and previews — refining BASE-02

| ID | Status | Observed difference and consequence | Completion evidence required |
|---|---|---|---|
| FILE-01 | PARTIAL | **Upload size is not equivalent.** W permits 100 MiB total file bytes in one multipart request, separately bounding request overhead at another 1 MiB. A's upload handler caps decoded files at 6 MiB each and 9 MiB total. A large screenshot/document batch can therefore fail in A despite both having Upload. E1. These handler limits are not an end-to-end proxy/body-size guarantee. | Choose limits independently from transport; test just below/at/above file and aggregate caps, request overhead, existing-name conflicts and aborted upload with synthetic data. |
| FILE-02 | PARTIAL | **Large-text reading differs.** W reads 256 KiB chunks and exposes Load more with byte offsets. A reads a bounded whole source of at most 2 MiB; larger content gets 413 plus stable metadata and a download-eligibility flag up to 64 MiB, not a paged preview. E2. W's smaller initial chunk can support reading larger files than A's larger single-read limit. | Decide whether progressive reading is desired; verify stable version/offset, Unicode boundaries, replaced/truncated file, cancellation and download fallback. Do not just raise A's whole-file cap. |
| FILE-03 | TO BE DEFINED | **HTML preview includes an execution-policy decision.** W FileViewer uses `srcDoc` with `sandbox="allow-scripts"` for HTML preview. A's FilePreview falls through to text for HTML, with no corresponding executable HTML iframe. E3. W's sandbox does not include `allow-same-origin`; it must not be described as ordinary same-origin page execution. | Decide inert source versus an isolated preview. Any added execution needs explicit network/origin policy, opaque-origin/CSP tests, malicious script/resource fixtures and navigation/unmount disposal. Do not assert sandboxing alone prevents all outbound requests. |
| FILE-04 | PARTIAL | **DOCX preview means different fidelity.** W accepts DOCX up to 10 MiB and converts through Mammoth to HTML, including data-URI images, with external-file access disabled and a restrictive response CSP. A extracts bounded text from `word/document.xml` only: 2 MiB compressed input/XML limits, 200,000 output characters, bounded ZIP entries/ratio/depth, no relationships/media/macros. E4. A document that opens with images in W may be text-only or refused in A. | Decide text-first versus rich preview separately from file-size limits. Verify images/tables/layout expectations, decompression abuse and external relationships. Reuse A's document guards; do not replace bounded extraction merely to match the Preview label. |
| FILE-05 | PARTIAL | **Source coloration is not the same language engine.** W maps many extensions to Prism/refractor grammars with plain fallback. A applies a small regex highlighter only to ten named languages in `highlightSourceLine`. E5. HTML/YAML/C++ and multiline/tokenization behavior need not resemble W despite a source tab in both. | Decide supported syntax languages and correctness expectations; use representative multiline/string/comment fixtures plus long-file responsiveness, lazy-asset refusal and plain fallback. No measured performance advantage is established here. |
| FILE-06 | PARTIAL | **Encoding changes whether a file is readable at all.** W explicitly recognizes UTF-16LE/BE BOMs, avoids splitting surrogate pairs and treats non-NUL invalid UTF-8 as replacement-decoded text. A rejects text decoding failures via fatal UTF-8 and marks a source binary on NUL in the first 8,192 bytes; no BOM-based UTF-16 branch in this handler. E2. A small Windows-generated UTF-16 log can lose its text preview independently of size. | Choose encoding policy; verify LE/BE BOMs, odd/truncated sequences, surrogate boundaries, invalid UTF-8 and genuine binary files. Keep encoding fallback separate from executable preview policy. |

### Shared state and reconnect — refining BASE-01/BASE-06

| ID | Status | Observed difference and consequence | Completion evidence required |
|---|---|---|---|
| DATA-01 | PARTIAL | **Read acknowledgement is not just pin/archive sync.** W's server sidebar state stores `readAt` server timestamps by session; its documented contract lets a read clear another browser's older unread marker. A's sidebar persisted schema holds families/projects/revision, not read receipts; `setActiveSession` clears unread/attention in the local session store. E6. Shared pins do not establish shared read state. This is bounded to these owners, not a claim about every notification path. | Decide whether reading on device A should clear device B. Test two browser contexts, late completion versus read ordering, clock authority, persistence/restart and family-versus-session identity. |
| DATA-02 | TO BE DEFINED | **Recovery versus fail-closed locks.** W uses `proper-lockfile` with a 10-second stale threshold and bounded retry, and sets aside unparsable sidebar-state files rather than overwriting them. A uses an exclusive `.lock` and intentionally leaves a crash-stale lock for offline operator removal; invalid state returns 503. E7. Recovery UX differs even though both serialize private atomic writes. This does not diagnose a lock bug. | Choose automatic stale recovery versus explicit operator repair. Prove live-owner exclusion, crash/dead-process handling, corruption preservation and no lost concurrent write. Do not copy a stale timeout without an ownership model. |
| DATA-03 | PARTIAL | **Reconnect protocol is not interchangeable SSE.** W subscribes then publishes `connected`, replays retained pending UI requests and sends the current partial streaming-message snapshot. A has sequenced per-session journal events, a default 2,000-event retention bound and `reset` when a cursor predates retained history. E8. A consumer cannot replace one client with the other by changing endpoint names; past-event delivery and current-state reconstruction are different mechanisms. | Select the promised reconnect guarantees; test over-retention disconnect, pending dialog closure, partial-message deduplication and source replacement with genuine server/browser boundaries. This pass establishes protocol difference, not lost-data reproduction. |

### Tool/configuration/resource contracts — refining EXT-02/BASE-04

| ID | Status | Observed difference and consequence | Completion evidence required |
|---|---|---|---|
| TOOL-01 | DONE | **Confirmed non-gap, and a comparison trap: CLI grammar is not stored-setting grammar.** P's `getToolListError` and A's `cliToolListError` both reject mixing plain names/patterns with modifiers in CLI selections; modifier lists cannot contain `*`. P's settings documentation permits mixing in stored `defaultTools`, which must not be mistaken for a CLI allowance. E9. `--tools read,+grep,-bash` is not an upstream feature missing from A. | Narrow static validation of both validators and P's CLI reference complete. Deferred MCP selection, no-tools precedence and stored-setting merge semantics remain separate, unverified criteria; no runtime compatibility claimed. |
| TOOL-02 | TO BE DEFINED | **Code mode budgets/admission differ substantially.** P's built-in runner caps the VM heap at 256 MiB, defaults to two workers and queues for a slot up to 60 seconds. W sets the worker default to eight when unset/empty. A's defaults are absolute ceilings: 32 MiB VM, 10 seconds, 64 tool calls, concurrency four and bounded I/O/source; it refuses beyond eight active sandboxes rather than that waiting policy. E10. A script succeeding in W can legitimately refuse in A. The 60 seconds above is worker admission wait, not an asserted universal script runtime default. | Decide budgets, queueing and nested-call policy as one resource contract. Test saturation, cancellation while queued, nested deadlock, output/memory limits and tool authorization. Do not infer process RSS from a VM heap limit or loosen ceilings for nominal parity. |
| TOOL-03 | TO BE DEFINED | **Skill installation is a different supply-chain operation.** W invokes `npx skills add … -y --agent pi` (up to 60 seconds) and interprets sanitized command output. A's registry installer fetches declared HTTPS Markdown, refuses redirects and validates SHA-256; explicit scope and capability are required at its route. E11. This is not equivalent package discovery/installation under a renamed namespace. A separately supports plugin packages; do not conflate them with this registry path. | Choose immutable bounded Markdown registry versus external installer execution, or explicitly separate both. Verify checksum/redirect/source changes, project trust, rollback and passive catalogue behavior; never add process execution implicitly to bridge an install button. |

### Runtime lifecycle — refining RUN-01/BASE-01

| ID | Status | Observed difference and consequence | Completion evidence required |
|---|---|---|---|
| RUN-04 | TO BE DEFINED | **Idle session lifetime is a product policy.** W has a default 10-minute idle timeout, permits zero to disable it, and selected-page leases renew the timer. It can evict an idle wrapper if another Pi process appended unseen disk entries. A owns detached runs and server runtime services, rather than exposing that Pi wrapper/lease/shared-Pi-file contract. E12. Do not interpret this as no cleanup in A or assume W kills an active run after ten minutes: busy/stop rules are separate. | Choose session-resource retention and external-writer policy explicitly. Test selected-tab lease expiry, closed tabs, busy run, idle eviction, fresh extension state and resource release. No shared writable foreign journal should be introduced incidentally. |
| RUN-05 | PARTIAL | **Stop acknowledgement and settlement differ at the wire boundary.** W's `abort` clears/recalls queued texts (and parked images), awaits SDK abort through its reset wrapper and arms forced-idle cleanup. A `stop()` aborts/cancels interactions and returns a stopped-shaped acknowledgement while stored state/replay remains nonterminal until durable accounting and cleanup settle. E13. HTTP success or an acknowledged stopped phase alone cannot authorize a replacement run; this is not a demonstrated bug in either product. | Verify stop during provider/tool/dialog/MCP wait, recalled queues, slow/uncooperative cleanup, repeated Stop and new same-session admission. Separate acknowledgement from terminal replay and preserve authentic interrupted usage. |
| RUN-06 | PARTIAL | **Retry defaults differ even within A's hosts.** P shared settings default to three agent retries; A CLI explicitly resolves three unless disabled/configured, whereas A HTTP run admission defaults `body.maxRetries` to two (bounded 0–5), and Core runtime also has a fallback of two. E14. The inspected HTTP construction does not select that count from `agentSettings.settings.retry.maxRetries`. Thus equal-looking settings do not imply equal retry counts across hosts. Actual failure reproduction has not been executed. | First decide whether host-specific override is intentional. Test synthetic transient failures under omitted/explicit request count and disabled/configured retry settings, with physical request counts and billable usage. Do not conflate agent retries with provider transport retries. |

### Detailed model policies — refining MOD-04

| ID | Status | Observed difference and consequence | Completion evidence required |
|---|---|---|---|
| MOD-05 | TO BE DEFINED | **Idle warming is an economic default, not cosmetic preference.** P's actual `SETTINGS_DEFAULTS` uses `idle`; A's provider-turn uses `options.cacheWarming ?? 'streaming'`. E15 confirms MOD-04's documentation finding in executable defaults. With eligible provider/model/cache economics and no override, the modes permit different idle behavior and potentially billable requests; this does not mean every session always warms or incurs a charge. | Decide whether to preserve A's default. If changing, verify omission versus explicit off/streaming/idle, eligibility/economic gates, post-stop lifetime and observed warming accounting with synthetic transports. |
| MOD-06 | DONE | **Confirmed non-gap: per-model compaction token overrides.** P and A both resolve reserve/keep-recent values by exact `provider/model`, independently per field, falling back to ordinary settings/defaults of 16,384 reserve and 20,000 recent tokens. E16. This closes only static existence and resolution order; trigger timing, summarizer routing and validation equivalence remain outside the criterion. | Source resolution/default paths inspected on both sides. No implementation proposed; test presence is not a new runtime pass. |

### Prompt inspection — refining CHAT-02

| ID | Status | Observed difference and consequence | Completion evidence required |
|---|---|---|---|
| CHAT-03 | PARTIAL | **Before-first-run and post-hook prompt views differ.** W `get_state` uses exact-prompt override, else transcript-backed `agent.state.systemPrompt`, else the current session getter before a first persisted prompt. A capabilities emits `effective.values.systemPrompt ?? ''`, while actual admission later resolves instruction sources before sending `instructions.systemPrompt`. E17. A blank configured panel need not mean no system instructions were sent, and W's post-run panel can retain handler changes that a freshly rendered getter would omit. Neither is proven to be a full final serialized physical request. | Label the inspected stage and temporal identity; synthetic test configured-empty plus project instructions, per-run hook edit, first-run versus later read, model switch and redaction. Prefer truthful provenance over a generic debug panel. |

### Side-session policy — refining SES-02

| ID | Status | Observed difference and consequence | Completion evidence required |
|---|---|---|---|
| SES-04 | PARTIAL | **A side chat cannot safely be reduced to “fork + panel”.** W inherits tools only through an allow-list intersection, excludes extension/MCP/Code mode/subagent tools, refuses malformed side metadata rather than widening permissions, adds a hidden model-visible history boundary, and filters own usage by metadata `createdAt` to avoid charging copied parent entries twice. Its allowed shell tools still permit writes. A has native fork/clone/accounting foundations but no this dedicated side policy. E18. Timestamp filtering is an observed implementation, not a recommended universal accounting identity. | Before SES-02 delivery, define immutable ancestry/usage ownership, malformed-metadata refusal, restored tool ceiling, parent-running behavior, nested-detour rules, search and deletion. Test copied timestamps and restart; no cache-prefix equivalence follows from copying text alone. |

### Plugin package implementation — focused verification of EXT-01/EXT-02/BASE-04

“Plugin” here separates the **distribution package** (extensions/skills/prompts/themes) from the **executable extension API**. Installing a package successfully does not establish that its resources were discovered or its factories ran. Following the user's clarification, acceptance measures what a native plugin can do to AiHarness, not whether Pi plugin files can be reused unchanged. Different import names, manifest namespaces, state filenames and CLI spellings alone are not missing capabilities; previously collected interoperability observations remain contextual evidence only.

| ID | Status | Verified implementation and Pi/Pi Web delta | Completion evidence required |
|---|---|---|---|
| PLG-01 | DONE | **Native resource declaration and actual discovery.** Native `aiHarness` manifests/conventions/filters contribute extensions, skills, prompts and themes. §§17–20 connect actual CLI/API/Web discovery to factory/tool execution, Markdown resource loading, browser skill instruction reading/prompt expansion and real terminal palette selection. §20 maps custom directories, empty arrays, patterns/exclusions and passive metadata to executed evidence. Naming/namespace differences are not gaps under the clarified scope. K1. | Closed for native declaration/discovery only. No Pi-manifest adapter, foreign plugin execution, browser CSS capability, package startup-network policy or whole lifecycle equivalence is implied. PLG-03/07 retain their separate requirements. |
| PLG-02 | DONE | **Native source grammar/ref transport.** §32 verifies actual npm exact/tag/range installation and native Git shorthand/HTTPS URL sources with branch, annotated tag and full commit pins. Branch/tag clones stay shallow; full 40/64-hex commits use matching SHA-1/SHA-256 repositories, shallow fetch, detached checkout and HEAD verification before publication. Pinned checks do not query remote refs. Restricted HTTPS hosts and credential/path rejection remain unchanged; script policy is subsequently revised by PLG-05 (§34). Native syntax remains `npm:`, `git:`/`#ref` or allowed local paths; no Pi punctuation adapter is needed. K2. | Real npm/loopback tarballs and real disposable Git repositories produce selected native command effects; actual emitted CLI installs an older unadvertised commit, executes its hook offline and checks its pin without remote probes. Failure cleanup, unchanged saved state on failed update and prior local/trust/host/path regression coverage are qualified separately. No live GitHub/registry/account, foreign store/ABI, full-history fallback, dependency/build policy or new browser campaign is claimed. |
| PLG-03 | DONE | **Saved declarations, startup and temporary packages.** §§25–26 implement native missing-install recovery, global/trusted-project `settings.packages`, source-relative paths/filters, per-package diagnostics/retry and temporary CLI npm/Git/local-package selection with retained cache. Offline prevents remote work; unpinned npm checks before replacement, Git refreshes, failed refresh retains usable bytes and pinned npm skips probes. CLI/Server own materialization boundaries; catalogue reads stay passive. Script policy subsequently follows the approved PLG-05 manager rules (§34). K3. | Closed for the approved native effects: §26 maps Core policy to actual CLI print/JSON/RPC/TUI, HTTP tool execution and browser declaration/reload/withdrawal receipts. Cache is not a permanent declaration. PLG-02 transport, PLG-04 wider installed-store precedence and PLG-05 peer/build policy remain separate; no Pi ABI/store compatibility or full installed campaign is claimed. |
| PLG-04 | DONE | **Native package selection/coexistence.** §§27–31 implement and separately qualify the seven user-approved decisions: trusted enabled project identity masks global across resource kinds; disable permits enabled global recovery, missing/failing project never implicitly restores global. Configured `autoload:false` remains a filter delta. Temporary packages co-load first; tools/options take first registration, commands remain accessible through disambiguated invocations and native provider definitions select last. Malformed package metadata uses conventions; healthy package extensions commit despite isolated import/factory errors. Safety/default non-package behavior stays distinct. K4. | §31 maps selection, resource, registration and executable-generation evidence to real CLI/JSON/RPC/TUI, HTTP tool/command/stale-request behavior and browser mask/disable/re-enable/history effects. Native UI/virtual-model/MCP admission, foreign provider-config semantics, full installed/global parity and unrelated PLG criteria are not closed by this receipt. |
| PLG-05 | DONE | **Pi-aligned native dependency policy.** §§33–35 implement and qualify all three approved choices: no forced script suppression, manager-specific peer omission and npm/pnpm/Bun direct/wrapper argument selection. Real prebuilt/Git-built packages import ordinary dependencies and the exact host Core namespace. Native copy/hoisted layouts preserve root/resource link safeguards. Scripts retain each manager's own authorization rules, including npm 12's allow-list; omitted metadata may still be queried for lock graphs. K5. | §35 maps real npm 12.1.0/pnpm 10.23.0/Bun 1.3.3, independent emitted Core and actual CLI effects, absent installed peer/dev packages, failed/cancelled build retention and successful recovery to executed evidence. Prior literal argv, trust/environment, API and lifecycle regressions are rerun. No foreign ABI, arbitrary package/version/OS certification, external-script-effect rollback, new browser or genuinely installed Core/CLI campaign is implied. |
| PLG-06 | DONE | **Approved reversible native activation.** §36 proves all four resource filters survive individual/group activation cycles in global/project scopes and durable restart. Safe untrusted-project disable remains available even with unavailable package files; activation is refused while valid global changes commit. Native policy deliberately avoids Pi Web's lossy individual disable, filtered bulk skips and blanket untrusted-toggle refusal, as explicitly approved. Reload hints cover same-identity executable peers, including an empty project mask; Web single toggles consume the same bounded batch result as groups. K6. | Core write/rollback/partial-outcome evidence, actual CLI filter cycles, real authenticated HTTP command effects and separate real/mock browser paths qualify the approved intent. Final four owning files133 PASS, eight Chromium cases/no retries, workspace/parity types, docs/diff/inventory PASS. Catalogue changes are not executable withdrawal; no Pi storage/ABI, full batch-update transaction or installed/global parity certificate is implied. |
| PLG-07 | DONE | **Native catalogue/executable lifecycle verified.** §§17–24 map install/disable/update/remove to explicit reload/restart and actual tool/command/hook/UI effects, including old sessions, pending tools, stale callbacks/responses and failed candidates. §24 repairs reproduced invalid-package inventory being mistaken for intentional removal on `/agent/reload` and CLI reload. The §24 default atomic policy remains for unsafe discovery and non-package failures; §§28–31 apply the subsequently approved package manifest fallback and per-extension import/factory isolation, reporting committed partial generations honestly. Failed workspace switches still safety-clear old handlers. RPC uses real process restart, not executable hot reload. K7. | Closed for the native lifecycle map in §24, not Pi wrapper/ABI equivalence, automatic startup installation, arbitrary Node-effect rollback, update-all transactions or exhaustive source/scope combinations. Catalogue disable/remove alone is explicitly not an unload receipt. |
| PLG-08 | DONE | **Bounded passive inventory is implemented.** A CLI standalone package administration and Server GET catalogue use Core package metadata; enabled paths still pass through a trusted executable loader. W `readPlugins` calls P resolution with an on-missing callback returning `skip`, producing diagnostics instead of installing missing packages during this list path. Focused native inventory/trust tests passed; this closes passive native inventory only, not every external-source or browser scenario. K8. | Source flow reviewed and existing Core/CLI-loader tests executed in the first focused Docker lot; no compatibility or full host lifecycle acceptance implied. |
| PLG-09 | DONE | **Approved independent native updates.** §37 proves per-package publication/rollback, continuation after failure, cancellation preserving earlier commits, exact npm skips with explicit reinstall and strict configured Git refs. Ephemeral outcomes cross Core/CLI/HTTP/Web without passive persistence; actual CLI signals and HTTP disconnect stop active work. Local removal preserves source bytes; loaded commands stay admitted until reload. P also lacks global rollback; its scope batching/concurrency are not copied. K9/§37. | Bounded native completion under all three approved choices; no global transaction, script-side-effect rollback, Pi storage/CLI adapter or universal installed/OS qualification. |
| PLG-10 | DONE | **Bounded native application effects verified.** §42 maps all five completion effects: physical provider request changes; guarded tool/result transformations; bounded continuation; durable branch-relative plugin/session state; executable native terminal and headless browser UI. Actual CLI modes, source HTTP/emitted Server, copied public Core, installed terminals and Chromium remain separate evidence. Native owner/hook/operation cancellation prevents stale publication. Pi API names/imports/store/renderer ABI are not the target; pinned Pi RPC also excludes custom component UI. K10/A6/§42. | Completed under the approved native effects/component scope with final27 files404 PASS, types, two installed PTYs and three zero-retry Chromium cases. Broader EXT-02, every provider/virtual-model/MCP/lifecycle combination, foreign code compatibility and terminal image/protocol criteria remain separate; no global parity certificate or GAP ACCEPTED exclusion. |
| PLG-11 | DONE | **Optional publisher notes delivered through native APIs.** §§43–44 implement safe local/default/custom/disabled discovery across four active resource kinds, silent initial baseline, identity/scope/project isolation, passive status reads, receipt-bound explicit acknowledgement, highest-seen numeric windows and downgrade retention. Both real TTY hosts show fresh-session full/condensed notes only after screen admission; Web Settings shows inert text/unread state and explicit Mark as read. No AiHarness changelog authoring/review or Pi namespace/store adapter. K11/§44. | Completion map: Core restart/scope/corruption/optional-file and copied emitted public APIs; actual regular/fullscreen empty-session resume/full/condensed plus print/JSON/RPC unchanged-seen silence; authenticated HTTP permissions/passivity/stale/trust refusal; real browser cold unread/ack/downgrade/inertness/zero model-import effects. Final15 files241 PASS, types and two zero-retry Chromium PASS. No new genuine pack/install, emitted Server, upstream runtime or universal OS qualification is claimed. |

## 4. Convention for Future Audits

| State | Meaning in this report |
|---|---|
| ABSENT | Dedicated compared native facility was not found in inspected owners. |
| PARTIAL | Foundation exists, but the explicit semantic/evidence gap is unresolved. |
| TO BE DEFINED | Product/security/compatibility scope needs a decision. |
| IN PROGRESS | Implementation or verification is actively underway. |
| BLOCKED | An external blocker with owner/release trigger prevents progress. |
| DONE | The row's bounded criterion is verified with recorded evidence. |
| GAP ACCEPTED | A dated user/product decision intentionally declines the criterion. |

Only DONE and GAP ACCEPTED count toward closure. Implementation proposals need separate approval and their own Docker/source/installed/API/browser evidence as applicable. A static baseline finding cannot close an integration criterion. Keep the report open until every row is DONE or GAP ACCEPTED.

## 5. Decisions and Accepted Gaps

| ID | Dated decision | Justification | Re-examination trigger |
|---|---|---|---|
| All open criteria | 2026-11-23: user requests the closest possible functional behavior to Pi and Pi Web, with explicit plugin implementation verification | Functional proximity is the preferred direction, replacing a neutral integrate-or-not stance. No individual implementation, foreign ABI compatibility promise, lifecycle-script permission, security weakening or accepted exclusion follows automatically | Concrete native capability/security contract and scoped acceptance evidence before implementation |
| EXT-02, PLG-01–PLG-11 | 2026-11-23: user explicitly wants equivalent plugin impact, not compatibility with Pi plugins | Use native AiHarness contracts to achieve comparable application effects. Pi import/manifest/API adapters and unchanged upstream plugin execution are not acceptance requirements. Existing findings are reframed; this is not acceptance of reduced plugin capability | A demonstrated missing native effect or an explicit later request for interoperability |
| EXT-02 / PLG-10 scoped tool-result behavior | 2026-11-23: user explicitly approves alignment with Pi on both identified points | Tool-result hooks may change bounded JSON details and normalized usage; handler failures preserve the last valid result and allow later handlers. Explicit veto/cancellation and host execution-capability ownership remain separate; no global permissive-hook policy | Scoped implementation/validation in §12; wider hooks/UI/session capabilities remain open |
| EXT-01/EXT-02 / PLG-10 terminal dialogs | 2026-11-23: user approves native declarative terminal interactions; first implementation lot limited to confirmation and selection on regular/fullscreen | Reuse native context/response/cancellation contracts, without executable custom TUI, Pi compatibility or print/JSON interaction. Input/editor fields are later lots, not implicit delivery | Validate genuine PTY and installed boundaries, commit this lot before continuing; §15 |
| PLG-03 configured and temporary sources | 2026-11-23: user approves automatic installation from configuration, network behavior like Pi, temporary packages with retained cache and an encadré native equivalent | Configuration/explicit temporary invocation authorizes package resolution outside offline; project declarations still require trust. No per-install confirmation is required. Retry missing failures later; preserve usable temporary cache on refresh failure/offline, refresh unpinned temporary sources when online. Catalogue reads stay passive and lifecycle scripts stay disabled; no foreign ABI/store compatibility follows | Implement by validated committed sub-lots; separately prove configured startup/reload, offline/failure diagnostics, temporary invocation/cache and actual resource effects |
| PLG-04 selection and resource precedence | 2026-11-23: user chooses A for arbitration points 1, 2, 4 and 5 | An enabled trusted project package masks the entire global package of the same identity, not only matching resource kinds. Preserve both installations and their filters. Disabling the project installation permits an enabled global installation to resume after successful reload. An enabled but missing/uninstallable project selection continues to mask global: warn, skip, continue with other packages and retry later as in PLG-03. Keep the existing `autoload:false` filter-delta case separate | Reproduce actual separately installed scope/version selection and native host effects before claiming implementation; PLG-04 remains PARTIAL |
| PLG-04 selected-package failure policy | 2026-11-23: user chooses C for arbitration points 3 and 6 after pinned Pi source review | For package extension import/factory errors, ignore the failed extension and continue loading others, without implicit global fallback or whole-generation restoration. An unreadable/invalid package manifest falls back to conventional resource discovery within the selected package; malformed resource fields are ignored while valid fields remain usable. Global remains masked. These decisions intentionally revise the earlier strict manifest-rejection/atomic package-reload policy in the PLG-04 scope; they do not authorize ignoring trust, unsafe paths/symlinks, bounds, credentials or lifecycle-script restrictions | Implementation must reconcile these approved changes with historical PLG-07 guarantees and test partial registration cleanup, resource discovery, old authority withdrawal and truthful diagnostics. This row is policy approval, not a new runtime receipt |
| PLG-04 explicit temporary coexistence | 2026-11-23: user chooses C for arbitration point 7 after pinned Pi source review | Resolve explicit temporary sources separately and order them before configured/installed package paths, without removing the selected project package. Deduplicate actual paths, not package identity across temporary versus persistent sets. Contribution collisions follow their own kind-specific rules; tools/flags use first registration in pinned Pi. This does not authorize arbitrary executable UI or relaxed trust | Separate resource selection/order evidence from actual co-loaded factories, collision diagnostics and host dispatch. Selection alone cannot close PLG-04 |
| PLG-05 scripts, peers and package managers | 2026-11-24: after the point-by-point pinned Pi comparison, user explicitly requests alignment on all three points | Stop imposing `--ignore-scripts` and its environment override; scripts follow selected npm/pnpm/Bun policy, including automatic materialization already authorized by PLG-03. Use pinned Pi's manager-specific peer suppression/omission arguments; omitted dependency metadata may still be queried for lock graphs. Adapt npm/pnpm/Bun and configured wrappers according to pinned Pi selection, including ambiguity refusal. This intentionally supersedes prior PLG-03/PLG-04 script restrictions, not project trust, offline, passive catalogue, credential filtering or resource safety. Git dependency installation stays production-only for recognized managers. Scripts are privileged; rollback cannot undo their external effects | Qualify argv plus real package/dependency/host effects; record any manager-specific limitations separately. No new Pi import/store/ABI compatibility is implied |
| PLG-06 native activation | 2026-11-24: user explicitly retains native behavior on both compared points and requests completed evidence | Keep enablement separate from filters for individual/group actions, including filtered packages. Retain safe untrusted-project disable while requiring trust for activation. Do not copy Pi Web's destructive resource-array replacement, filtered bulk refusal or blanket refusal of untrusted deactivation. Preserve the approved PLG-04 project/global selection policy | Verify durable filters in both scopes, partial outcomes, real effects and honest reload-pending presentation; §36. This is functional acceptance, not a GAP ACCEPTED exclusion |
| PLG-09 update batches | 2026-11-24: user chooses per-package atomicity, continuation after package-specific failures, and skips exact npm versions in update-all while retaining explicit reinstall | Keep earlier committed packages when a later target fails. Continue independent targets and return a truthful per-package outcome; cancellation stops new work and attempts to interrupt the active operation without undoing published successes. Update-all skips exact npm versions, while an explicit package update may reinstall that exact version. Git always reconciles the configured ref, never implicitly unpins. This does not authorize global rollback or undo of external script effects | Verify partial failure/cancellation, pin selection, durable files/state and unchanged admitted code until reload across owning native boundaries; PLG-09 remains PARTIAL |
| EXT-01/EXT-02 / PLG-10 executable terminal components | 2026-11-24: user explicitly selects executable terminal components and Web headless adaptation, not importing Pi components | Add native AiHarness component capability rather than limiting future UI to declarative forms. Pinned Pi exposes focused custom component factories; Pi Web executes/adapts them server-side through headless rendering/input. Native API/type/factory names need not match Pi. This supersedes the earlier executable-terminal exclusion as a future product boundary, not the historical scope of delivered dialogs. No browser plugin JavaScript/React/DOM execution, upstream ABI compatibility, numeric limits, hard sandbox or universal host support is implicitly approved | Define the native lifecycle/transport and qualify terminal plus headless Web effects in bounded committed lots; §38. Keep current support tables truthful until implementation passes |
| PLG-10 Web idle-command UI admission | 2026-11-24: user explicitly validates §40 option A after confirming functional alignment with Pi Web | Permit a command/session-owned native UI operation while the Web session is idle, without starting the model or fabricating a model run. Retain authentication, fresh trust, owner withdrawal, cancellation and independent operation ownership. This supersedes active-model-run-only admission for this new executable component path, not all existing declarative interactions. No Pi imports/protocol or browser plugin code | Implement independent headless operation/transport and prove idle admission, zero model calls, fresh authorization, retirement and browser input/reconnect; approval alone is not implementation or closure |
| EXT-02 first host-control lot | 2026-11-26: user explicitly selects §45 option A after confirming pinned Pi behavior | Authorize native user/custom messages, existing steer/follow-up admission and current-run stop; idle messages may initiate real potentially billable model work. Capture owner/generation/session/caller lifetime, preserve provenance/accounting/limits and refuse stale/foreign handles. No raw global runtime or process shutdown, selection/navigation/provider/wire/renderer/MCP activation expansion follows | Qualify Core capability ownership first, then distinct actual CLI/RPC/Server/browser host effects before claiming delivery; §46 is Core only |
| Report organization | 2026-11-23: user requested consolidation into this report | Documentation consolidation approved; plugin verification is added here rather than recreating a separate second report | A separately authorized new audit scope |

### Plugin alignment sequence under the user's direction

1. **Compare plugin effects first:** EXT-01/02 and PLG-10 — define scenarios for tools, commands, providers, context transformation, execution/session control and UI using each application's own API. Do not start with an interoperability layer.
2. **Make native packages deliver those effects:** PLG-01/03/04 — native resource declarations, configured/temporary package consumption and project/global identity precedence. A catalogue entry or changed state file is not enough.
3. **Align functional installation/reconciliation:** PLG-05/09 — dependencies and failure outcomes; §32 closes PLG-02 native version pinning. Matching Pi's source syntax is optional, lifecycle-script execution a separate permission.
4. **Qualify real host behavior:** PLG-06/07 — state/filter retention and actual tool/command/UI changes after the appropriate reload/restart across CLI/RPC/Server/Web.
5. **Package presentation parity delivered:** PLG-11 closes in §44; preserve PLG-08's passive reads and the explicit presentation/acknowledgement boundary.

### Native plugin impact map for EXT-02 / PLG-10

This is a source-backed starting map, not a new all-host parity certificate. Owners: Core `extensions/extension-registry.ts` (`ExtensionAPI`, hooks/runtime context), `extensions/execution-hooks.ts`, `agent/runtime.ts`, `sessions/session-manager.ts`, and `docs/ai/topics/native-extension-contract.md`. The prior 216 tests retain only their recorded scopes; additional native behavioral scenarios are required before full impact equivalence can be claimed.

| Desired effect | Native AiHarness foundation | Actual boundary to verify against Pi/Pi Web |
|---|---|---|
| Add executable model tools | `registerTool`, tool results, progress and execution hooks | Declaration/selection, nested calls, rich results and real execution; a registered tool must reach the intended host |
| Add application commands/options | `registerCommand`, `registerOption`/`getOption` | CLI slash/options, native RPC/Server dispatch; headless text is not slash dispatch and HTTP does not gain contributed argv flags |
| Add model/provider capabilities | `registerProvider`, `registerVirtualModel`, owned MCP registration | Native host composition and selection; a factory registration alone does not prove usable model selection everywhere |
| Change model-visible input/context | `before:agent`, `before:provider` | Initial versus per-request transforms, source provenance and physical dispatch; request projection need not mutate persisted history |
| Gate or transform tool/output behavior | `before:tool`, `before:model`, `before:message`, `before:tool:result` | Exact veto/replacement semantics, output boundaries, provider accounting versus accepted tool-usage overrides, and downstream execution |
| Influence execution flow | `before:turn:end`, `before:agent:settle`, bounded continuations | Successful-turn/settlement timing, cancellation and existing budgets; observation alone does not imply control |
| Act on sessions and persistent plugin state | Runtime `SessionManager`, custom entries/messages, active ancestry and branch/summary/compaction hooks | Supplied host context, branch-relative restoration, idle/busy admission and reload; not a general cross-process transaction |
| Change terminal UI and ask the user | Text panels/dialogs plus native `requestTerminalComponent`; RPC optional `context.ui` | §§39–42 deliver executable focused terminal components with owned input/result/disposal and bounded filtered frames; actual regular/fullscreen, model/direct tools and installed PTYs prove reach. RPC/print do not acquire a terminal renderer; pinned Pi RPC likewise rejects custom UI |
| Change browser UI and ask the user | Server text widgets/declarative forms plus native Node headless components | §42 proves command/session-owned idle UI with zero model work, active model-tool UI, canonical frames, bounded native input, cold reconstruction and retirement. Factories stay on Server; browser receives inert text/styles, not plugin React/DOM |
| Apply/remove plugin effects live | Managed executable generations and owned cleanup | Verify active tools/commands/hooks/widgets and pending work after disable/update/remove plus reload; catalogue changes alone do not unload code |

Earlier recommendations below remain proposals and safety cautions, not decisions to reject upstream behavior. The user favors closeness; no open criterion is marked GAP ACCEPTED on the basis of an earlier recommendation.

### Recommended arbitration order

| Order | IDs | Recommendation, benefit and risk | Relative effort / dependency |
|---|---|---|---|
| 1 | CHAT-02 | Define the inspected prompt/context precisely before expanding diagnostics; avoids misleading debugging and accidental secret exposure | Medium; explicit snapshot provenance first |
| 2 | SES-02 | Consider native side chats for human detours during long runs. Reuse safe fork infrastructure, but define its own relation and policy. Upstream's `read-mostly` list includes bash/PowerShell and is **not read-only**; copying it verbatim would preserve mutation authority | Large; session/accounting/tool policy plus separate browser evidence |
| 3 | MOD-02 | Consider on-demand account quota/balance panels for the providers actually used. Keep token-cost estimates visibly separate from account entitlement | Medium to large; provider-specific authenticated read contracts and secret handling |
| 4 | MOD-01 | Add router management only if local GGUF operation is a real use case; compatible inference already works conceptually through LocalProvider | Large; trusted model-control endpoints, resource/download/cancellation budgets |
| 5 | TERM-01–TERM-04 | Select terminal improvements individually: navigation and display usability before a general custom TUI/protocol stack | Medium to large; terminal capability/fallback matrix and PTYs |
| 6 | RUN-01, RUN-03 | Prefer documented service-manager/manual update and explicit SDK recipes first; add automation only for an identified deployment/embedding gap | Medium to large; installed distributions and lifecycle ownership |
| 7 | CHAT-01, PREF-01 | Optional presentation/localization additions driven by actual demand; prefer local PlantUML or retain explicit per-source disclosure consent | Medium; rendering dependency or translator maintenance |
| Preserve pending decision | SES-01, SES-03, EXT-01, EXT-02, MOD-03, MOD-04, RUN-02, SEC-01 | Preserve native identity, security, privacy and billable defaults. Do not adopt foreign stores/ABIs, Radius, telemetry or idle warming merely to match a checkbox | Potentially large compatibility burden; explicit scope/trust/economic decision first |
| No duplicate work | BASE-01–BASE-06 | Keep existing native capabilities; investigate only reproducible functional deltas | No feature implementation recommended by this inventory |

Upstream side-chat ADR still lists reply-back/promotion and empty-detour persistence follow-ups. They are not delivered upstream capabilities to count as AiHarness gaps.

### Finer-grained decision priorities

1. **Highest clarity value:** RUN-06 (cross-host retries), CHAT-03 (prompt provenance), FILE-06 (UTF-16 readability). They are concrete user-facing distinctions, not a request for a new subsystem. Reproduce before declaring a native bug.
2. **High workflow value:** FILE-02 (progressive log/source reading), DATA-01 (cross-device read receipts). Specify data/version/time ownership before UI changes.
3. **Explicit security/resource choices:** FILE-03 (HTML execution), TOOL-02 (sandbox ceilings/admission), TOOL-03 (installer subprocess), DATA-02 (stale-lock recovery), RUN-04 (retention). Do not adopt upstream defaults indiscriminately.
4. **Fidelity rather than feature count:** FILE-01/04/05. Agree on expected sizes, document content and language coverage before adding dependencies or raising limits.
5. **Protect existing native boundaries:** DATA-03/RUN-05 for reconnect/settlement; SES-04 if side chats are selected; MOD-05 for idle cost. An adapter must not translate only event/field names while discarding guarantees.
6. **No new work justified by this comparison:** TOOL-01 and MOD-06. Neither mixed CLI tool lists nor per-model compaction resolution establish a missing native feature.

Qualitative ordering only: no measured effort, performance benefit, exploit severity or migration approval is assigned.

## 6. Delivery Journal

| Date | ID(s) | Old → New | Evidence | Validation | Notes/decision |
|---|---|---|---|---|---|
| 2026-11-23 | TERM-01–TERM-04, MOD-01–MOD-04, SES-01–SES-03, EXT-01–EXT-02, RUN-01–RUN-03, CHAT-01–CHAT-02, PREF-01, SEC-01, BASE-01–BASE-06 | Not recorded → §3 states | P1–P4/W1–W9/A1–A10 in §8; report and two navigation entries | `git status --short` initially empty; `git rev-parse HEAD`, upstream clone/rev-parse/status and package inspection succeeded; source reads/searches completed | Static review only; no application test pass or final gap acceptance claimed |
| 2026-11-23 | First-pass 26 IDs listed above | States unchanged; first-pass documentation validation recorded | This report, `docs/audit/README.md`, `docs/ai/project-map.md` | `make lint-docs`: PASS (111 Markdown files, 1,641 local links); `git diff --check`: PASS; prescribed placeholder scan: no matches; Node inventory assertion: PASS (26 unique IDs; 6 DONE/9 PARTIAL/4 ABSENT/7 TO BE DEFINED; 23.1% closure) | Initial auxiliary Python count command could not run because `python3` is unavailable; replaced by the successful Node assertion. No runtime tests were run for documentation-only changes. |
| 2026-11-23 | FILE-01–FILE-06, DATA-01–DATA-03, TOOL-01–TOOL-03, RUN-04–RUN-06, MOD-05–MOD-06, CHAT-03, SES-04 | Not separately recorded → §3 states | Actual source reads/searches E1–E18; retained first-pass findings | `git status --short`, `git rev-parse HEAD`, both upstream `rev-parse HEAD`/`status --short`: product baseline and clean pinned upstream clones confirmed | Documentation-only dirty tree retained; no runtime/visual/account qualification |
| 2026-11-23 | Second-pass nineteen IDs listed above | States unchanged; second-pass documentation validated | Second-pass findings and navigation entries before consolidation | `make lint-docs`: PASS (112 Markdown files, 1,644 local links); `git diff --check`: PASS; prescribed placeholder scan: no matches; Node arithmetic assertion: PASS (19 unique IDs, 2 DONE/11 PARTIAL/6 TO BE DEFINED, 10.5% closure) | TOOL-01 checked against Pi's actual validator and CLI reference; no application tests or typechecks run. Historical counts apply to that pass, not the current combined inventory. |
| 2026-11-23 | All 45 §3 IDs | Two reports → one consolidated report; criterion states unchanged | This report, `docs/audit/README.md`, `docs/ai/project-map.md`; separate second report removed at user request | Transfer assertion: PASS (all 19 detailed criteria/statuses and 18 evidence rows preserved; MOD-05 internal reference adapted); inventory assertion: PASS (45 unique IDs, 8 DONE/20 PARTIAL/4 ABSENT/13 TO BE DEFINED); `make lint-docs`: PASS (111 Markdown files, 1,641 local links); `git diff --check`: PASS; placeholder/deleted-link scans: no matches | Both passes' recommendations, source anchors, API distinctions and historical validation retained. Consolidation-time closure 17.8%; no product changes, new runtime evidence or gap acceptance in that batch. |
| 2026-11-23 | PLG-01–PLG-11; direction for all open criteria | Not separately recorded → §3 plugin states; functional proximity preferred | K1–K11; no product edits; user instruction recorded in §5 | Source comparison of Core installer/loader, CLI startup, actual Server routes and Web/Pi package managers; no upstream runtime executed | Eleven additional criteria; existing EXT/BASE findings retain their bounded meanings. Cross-scope collision and commit-ref compatibility remain traced, not reproduced failures. |
| 2026-11-23 | PLG-01, PLG-05–PLG-09 (bounded native controls only) | Existing coverage → fresh native test evidence; compatibility states unchanged | Core plugins, CLI loader and Server resource batch owners | `make test TEST_ARGS='packages/core/src/plugins packages/cli/src/extensions/extension-loader.test.ts packages/server/src/runtime/plugin-service.test.ts packages/server/src/api/resource-batches.test.ts'`: PASS, 6 files/152 tests; Docker image builds Core/CLI/Server/Web first | The requested `runtime/plugin-service.test.ts` selector does not exist and selected no tests; no credit assigned to it. Actual executed files: Core plugin-service 17, npm-source-override 27, package-command 31, npm-argv-admission 38, CLI loader 16, Server resource-batches 23. No real registry or account qualification. |
| 2026-11-23 | PLG-01, PLG-05, PLG-07, PLG-10 (bounded native host controls only) | Existing coverage → fresh HTTP/manifest test evidence; compatibility states unchanged | Core manifest, configured Server plugin service and HTTP extension/npm owners | `make test TEST_ARGS='packages/server/src/runtime/configured-plugin-service.test.ts packages/server/src/api/npm-settings-http.test.ts packages/server/src/api/extension-execution-http.test.ts packages/core/src/extensions/module-manifest.test.ts'`: PASS, 4 files/64 tests | Correct configured-plugin-service owner executed: 3 tests; npm HTTP 27, extension execution HTTP 1, Core manifest 33. Separate lot, not browser/installed-plugin/upstream compatibility acceptance. |
| 2026-11-23 | All 56 §3 IDs | Plugin review and navigation consistency validated; states unchanged | This report and its two navigation entries | `make lint-docs`: PASS (111 Markdown files, 1,641 local links); `git diff --check`: PASS; Node inventory/category assertion: PASS (56 unique IDs, 9 DONE/28 PARTIAL/5 ABSENT/14 TO BE DEFINED, 16.1% closure); placeholder scan: no matches | Product baseline unchanged. Two passing native lots total 216 tests; this batch did not establish all-host plugin impact equivalence. Unmodified Pi plugin compatibility was not proven and is not required by the subsequent user clarification. |
| 2026-11-23 | EXT-02, PLG-01–PLG-11; all-criteria summary | EXT-02 TO BE DEFINED → PARTIAL; plugin acceptance reframed around native application impact | User clarification; Core `extensions/extension-registry.ts:270–290`; `docs/ai/topics/native-extension-contract.md` host/effect map; report and two navigation entries | `make lint-docs`: PASS (111 Markdown files, 1,641 local links); `git diff --check`: PASS; Node inventory/category assertion: PASS (56 unique IDs, 9 DONE/29 PARTIAL/5 ABSENT/13 TO BE DEFINED, 16.1% closure) | Pi plugin code/import/manifest compatibility is not requested. Native equivalent-effect scenarios replace adapter prerequisites; no reduced capability accepted, no product changes or new runtime tests. Earlier test evidence remains limited to its recorded scopes. |
| 2026-11-23 | EXT-02, PLG-10; §11 scoped verification | Existing evidence → strengthened native impact receipt; parent criteria remain PARTIAL | Three test/fixture edits listed in §11; unchanged product source; P runner tool/context/result boundaries and W command composition inspected | §11 exact seven-file `make test` command PASS before/after, 39 tests each; `make typecheck` PASS; focused installed CLI `make test` command FAIL with SIGSEGV/Error 139 before individual results; `make lint-docs` PASS (111 files/1,641 links), `git diff --check` PASS, inventory assertion PASS (56 unchanged criterion states), placeholder scan no matches | Test assertions only: actual context/tool argument delivery, original history preserved and no execution after veto. No whole-plugin equivalence, no product policy change; installed boundary unqualified, no retry/cause claim. |
| 2026-11-23 | EXT-02 / PLG-10 scoped result hooks; §12 | Two identified policies → user-approved bounded implementation; parent states unchanged | Three Core product files, owning Core tests/public declaration fixture, existing emitted/installed CLI fixture and HTTP scenario; EN/FR contributor and native contract docs | RED: 4 failed/35 passed in two owning files before implementation. First candidate: 98 focused PASS/types PASS/one browser PASS. Final candidate: 99 focused PASS, typecheck exit0, five outside-checkout installed cases PASS/402 unselected, one zero-retry Chromium PASS; exact commands and interrupted earlier-candidate global campaigns in §12; `make lint-docs` PASS (111 files/1,641 links), `git diff --check` PASS, inventory assertion PASS (56 unchanged IDs), placeholder scan no matches | Partial result metadata/usage overrides now persist and count once; faulty handlers diagnose and continue. Explicit veto/abort and capability provenance retained. Historical SIGSEGV and interrupted full campaigns remain separate, not repaired or counted green. |
| 2026-11-23 | EXT-02 / PLG-10 context and private session state; §13 | Existing evidence → strengthened SDK restoration/branch receipt; parent states unchanged | One existing SDK test strengthened; this report only; product source unchanged from `00dd8691` | Four-file baseline/final Docker lots: 57 PASS each; first strengthened expectation: 56 PASS/one FAIL, corrected from existing custom-message projection; final typecheck PASS; separate installed declaration/PATH-bin subset: three PASS/404 unselected; docs lint and diff check PASS | User approves bounded scope and same-criteria reproduction rule. No product gap demonstrated, new policy decision, browser/cold-HTTP qualification or all-plugin closure; commit this validated lot before selecting another |
| 2026-11-23 | EXT-01/EXT-02 / PLG-10 bounded declarative UI; §14 | Existing evidence → strengthened real browser lifecycle receipt; parent states unchanged | One existing browser scenario plus this report; unchanged product source | Same six-file Docker command before/after: 27 PASS each; same zero-retry browser selector before/after: one PASS each; final typecheck PASS; docs lint/diff check PASS | Real form response, page reload, cancel, HTTP Stop and stale-response refusal qualified only within the named scenarios. No native custom renderer, terminal dialog implementation, new package-lifecycle scope or broad UI closure |
| 2026-11-23 | EXT-01/EXT-02 / PLG-10 native terminal confirm/select; §15 | Approved missing terminal callback → bounded implementation; parent criteria unchanged | CLI adapter/composition/command forwarding; four unit controls/two PTYs reused by genuine installed probes; native/terminal/EN-FR docs | Initial two PTYs RED; final six-file115 PASS, installed2 PASS/407 unselected, keyboard25 PASS/types PASS; parity first fails Core compiler SIGTRAP before installed results, exact reprise passes that prerequisite then deliberately SIGTERM-interrupted outside scope; docs/diff checks PASS | Same-criteria compiler incident not reproduced and not treated as blocking under user rule; original failed/interrupted campaigns are not green. No compiler change or global parity certificate; commit bounded lot before input/editor work |
| 2026-11-23 | EXT-01/EXT-02 / PLG-10 native terminal input/editor; §16 | Approved follow-up → bounded text implementation; parent criteria unchanged | Existing terminal adapter/EditorState, input gate and same emitted/installed fixture; native/terminal/EN-FR docs | RED two FAIL/four PASS; final nine files169 PASS, installed2 PASS/407 unselected, typecheck PASS; docs/diff/inventory checks PASS | Input Enter/editor Ctrl+S, inert text paste, isolated bounded Unicode edits and retained cancellation lifecycle. No new framework, custom form, executable renderer, global campaign or historical incident repair; commit before another lot |
| 2026-11-23 | PLG-01 / PLG-03 saved native CLI package; §17 | Existing declaration evidence → actual install/startup/tool/filter/installed execution receipt; parent criteria unchanged | Two existing CLI owners plus one installed test and this report; product unchanged from `e6fbd8ba` | Baseline/strengthened95 PASS; final four-file100 PASS/types PASS; installed command first SIGSEGV/Error139 before results, same frozen command then1 PASS/409 unselected; docs/diff/inventory PASS | User requires treated IDs/global counts at each advance. Bounded lot validated; 9/56 closed/47 open unchanged. Native saved path works without a product correction; automatic/temporary packages, other sources/hosts and identity precedence remain open |
| 2026-11-23 | PLG-01 / PLG-03 Server package path; PLG-07 bounded withdrawal; §18 | Declaration/catalogue evidence → actual HTTP execution/reload and emitted service-restart receipt; parent criteria unchanged | Existing combined Server package case strengthened; package variant in existing emitted TypeScript fixture; report only | Isolated owner before/after1 PASS; first full77-case group74 PASS/3 FAIL, identical reprise reproduces; session-local fixture admission correction then five files77 PASS/typecheck PASS; docs/diff/inventory PASS | Prior case's project tool allow-list is preserved, not weakened. No increased timeout/product change/global failure waiver. Same-Node-process service restart, not OS-process restart or browser/package parity; 9/56 closed/47 open unchanged |
| 2026-11-23 | PLG-01 closure; §20 | PARTIAL → DONE for native resource declaration/discovery; PLG-03/07 unchanged | Two existing process/browser scenarios and report; no product edits | Docker five files166 PASS; real Chromium1 PASS/no retries; workspace/parity types PASS; docs/diff/inventory PASS | Four resource kinds and their actual native host consumers mapped separately; no CSS/plugin ABI/network/lifecycle equivalence inferred |
| 2026-11-23 | PLG-01 / PLG-03 browser package path; PLG-07 bounded withdrawal; §19 | Existing direct-extension browser receipt → actual Settings package/composer/effect lifecycle; parent criteria unchanged | One existing real browser scenario and this report; no product edits | Original browser1 PASS; expanded first candidate1 FAIL and identical reproduction1 FAIL with rate-limit UI evidence; SPA candidate1 FAIL/Settings control1 PASS due missing New chat step; corrected final Chromium2 PASS/zero retries, types PASS; docs/diff/inventory PASS | No quota/timeout increase, in-case429 retry or new framework. Real UI installation/admission/disable/reload, native composer, inert widgets/answers and retained history qualified; not all package kinds/scopes/lifecycles. Audit9/56 closed/47 open unchanged |
| 2026-11-23 | PLG-07 managed HTTP lifecycle; §21 | PARTIAL → stronger actual update/remove/in-flight evidence; parent criterion unchanged | One existing HTTP npm owner and report; no product edits | First selector FAIL on fixture status; corrected selector FAIL on function identity, same-candidate reprise FAIL; next FAIL on shared parent cleanup assumption; corrected five files53 PASS/types PASS; docs/diff PASS | Native rollback restores factories by re-execution. Retention is proved by old commands/source owner and authorized callbacks, not Object.is(function); managed deletion checks its owned tree, not shared parents. No network/quota/timeout/policy relaxation |
| 2026-11-23 | PLG-07 CLI/RPC lifecycle; §22 | PARTIAL → real terminal replacement/removal and RPC process-restart evidence; parent unchanged | Existing TypeScript process owner plus report; no product edits | First three-case selector1 PASS/2 FAIL/45 unselected due whole-registry counter assumption; corrected3 PASS; final three files94 PASS/types PASS; docs/diff PASS | Exact tool results7→8→absent, transitive dependency bytes, failed syntax retention, actual CLI local removal preserving source bytes and original durable history; no RPC executable hot reload claimed |
| 2026-11-23 | PLG-07 browser replacement/removal; §23 | PARTIAL → actual UI replacement/removal evidence; parent unchanged pending metadata-rejection check | Existing browser scenario/read-budget fixture plus report; product unchanged | Six-run candidate1 FAIL/1 PASS; identical reprise same; split2 PASS/1 FAIL, trace reproduction same; corrected pre-case admission then Chromium3 PASS/zero retries/types PASS/docs PASS | Two short native chains, real Remove confirmation/catalogue, new source effects after reload, old-session history and inert output. Server quota/timeout unchanged; fresh counters rechecked before case body, no in-case429 retry |
| 2026-11-23 | PLG-07 metadata rejection and closure; §24 | PARTIAL → DONE for native executable package lifecycle; PLG-01 DONE/PLG-03 PARTIAL unchanged | Core discovery mode, CLI/Server composition, three existing test owners and native contract/report | Same frozen HTTP selector1 FAIL/27 unselected twice; corrected targeted5 PASS/89 unselected; final nine files151 PASS, Chromium3 PASS/no retries, workspace/parity types PASS; docs/diff/inventory PASS | Invalid active metadata now rejects explicit reload rather than looking like removal; startup isolation and disabled cleanup preserved. Full criterion-to-evidence map recorded; startup/network/temporary-source policy still requires user arbitration |
| 2026-11-23 | PLG-03 approved policy and Core restoration; §25 | PARTIAL → policy approved plus bounded Core materialization; parent unchanged | Core service and existing unit fixture, map/contract/report | Initial19 PASS/types PASS; strengthened final three files77 PASS/workspace+parity types PASS; docs/diff PASS | Saved key/source/filter/enablement retained; offline/disabled/untrusted gates, isolated failures/retry, missing-tree rollback, independent-service lock recheck and abort tested with synthetic npm. No automatic host/settings/temporary-cache delivery claimed |

| 2026-11-23 | PLG-03 configured/temporary resolution; §26 | PARTIAL → DONE under approved native policy; PLG-04 wider precedence remains PARTIAL | Core resolver/cache, CLI including early JSON/RPC, Server resolution/warnings, readonly Settings and owning scenarios | Final eight files251 PASS; Chromium4 PASS/no retries; workspace/parity types PASS. Frozen provider-reload failure reproduced156 PASS/1 FAIL before correction; earlier fixture/startup attempts retained below | Actual configured and cached temporary providers/tools execute across owning hosts; private cache metadata never registers permanently, project trust/offline remain authoritative, passive reads never materialize |

| 2026-11-23 | PLG-04 Core selection; §27 | PARTIAL → bounded selection/reload command evidence; parent unchanged | Core service/owning scenario, native contract/report | Same frozen selector one FAIL/22 unselected twice; final three files83 PASS/types PASS | Project version replaces global resource selection, whole-package masking and disabled/trust fallback; temporary coexistence order remains separate from collision/host acceptance |

| 2026-11-23 | PLG-04 package manifest fallback; §28 | PARTIAL → approved metadata fallback implemented; parent unchanged | Core inventory, existing Core/CLI/HTTP scenarios and native docs | Identical frozen Core selector one FAIL/22 unselected twice; target53 PASS, final three files102 PASS/types PASS | Invalid JSON/field types use conventional resources with fixed warning; symbolic links, byte limits and path confinement remain enforced. Import/factory isolation and collisions remain separate |

| 2026-11-23 | PLG-04 explicit Core failure isolation; §29 | PARTIAL → loader primitive validated; parent unchanged | Shared loader/registry and existing CLI facade owner, docs | Identical frozen selector one FAIL/16 unselected twice; final three files60 PASS/types PASS | Healthy opted-in package candidates commit; failed partial registrations and previous handlers retire; non-package errors retain atomic behavior. Host opt-in and collisions remain pending |

| 2026-11-23 | PLG-04 Core contribution coexistence; §30 | PARTIAL → opt-in per-kind layers; parent unchanged | Registry/loader and existing registry scenario, native docs | Identical frozen selector one FAIL/13 unselected twice; corrected final three files61 PASS/types PASS | Tools/options first, numbered commands, last native provider factory, hooks both; owned withdrawal and failed provider cleanup. Actual host opt-in remains separate |

| 2026-11-23 | PLG-04 host composition and closure; §31 | PARTIAL → DONE under seven approved native decisions | CLI bootstrap/main/JSON/RPC, resource/theme adapters, Server DTOs, Web warnings and actual owning/browser scenarios | Final thirteen files338 PASS, Chromium5 PASS/no retries, workspace/parity types PASS; prior ordering defect reproduced and fixture failures preserved | Source/resource/registration identity mapped separately; partial package generation commits and old requests retire. Default unsafe/non-package behavior and unrelated API guards preserved |

| 2026-11-23 | PLG-02 native source/ref transport; §32 | PARTIAL → DONE for representative native installation/version pinning | Core installer/checks and existing package scenario; native contract/map/report | Original frozen Git selector one FAIL/23 unselected twice; final four files135 PASS and workspace/parity types PASS; fixture failures retained in §32 | Real npm loopback and Git repositories, selected command effects, actual emitted CLI pinned installation/offline hook/check. No host/protocol expansion, lifecycle scripts, live accounts or whole installed/browser campaign |

| 2026-11-24 | PLG-05 approved policy and first native implementation; §§33–34 | TO BE DEFINED → PARTIAL; no criterion closure | Core manager selection/install/environment, existing Core/CLI/HTTP fixtures and AI contracts | Frozen original selector two FAIL/24 unselected twice; final six files194 PASS/types PASS; script allow-list fixture and unreproduced CLI incident retained in §34 | Selected-manager scripts, recognized peer suppression and native argv adapted. Real npm builds and failed-build rollback execute; actual pnpm/Bun layouts/dependencies/host identity remain unqualified |

| 2026-11-24 | PLG-05 real managers and closure; §35 | PARTIAL → DONE for approved native dependency policy | Core native copy layouts, test-only pinned managers, existing package scenario and AI contracts | Three-case original/frozen reprise each3 FAIL/26 unselected; first complete campaign196 PASS/1 FAIL, identical frozen reprise197 PASS; subsequent Bun metadata failures reproduced and corrected; final six files197 PASS/workspace+parity types/docs/diff/inventory PASS | Real package/Git dependencies, exact emitted host identity, CLI effects, omitted peer/dev files and failed/cancelled-build recovery. Original CLI incident remains unclassified/non-reproduced; no speculative runtime fix or global acceptance |

| 2026-11-24 | PLG-06 native activation and closure; §36 | PARTIAL → DONE under both approved native choices | Core reload hint, Web single/batch composition, existing Core/HTTP/browser scenarios and AI contracts | Red Core1 FAIL/1 PASS twice; browser missing-notice1 FAIL twice; intermediate optimistic regression2 FAIL/1 PASS twice; quota/status attempts retained; final four files133 PASS, Chromium8 PASS/zero retries, workspace/parity types/docs/diff/inventory PASS | All four filters retained globally/project; safe cleanup, partial refusals, scope fallback and code withdrawal mapped separately. Before-case reservation and two bounded browser journeys preserve server quotas and existing deadlines |

| 2026-11-24 | PLG-09 independent updates and closure; §37 | PARTIAL → DONE under three approved choices | Core outcomes/policy, CLI signals, HTTP disconnect, Web feedback and existing owning scenarios | Batch/HTTP/CLI failures reproduced; stale manager-return assertion and browser envelope fixture failure retained/reproduced; final nine files266 PASS, Chromium3 PASS/zero retries, workspace/parity types/docs/diff/inventory PASS | Earlier commits survive failure/cancellation; independent work continues unless cancelled; exact npm pins skip while explicit reinstall remains; Git refs stay fixed, local bytes survive unregister and admitted commands change only after reload |

| 2026-11-24 | EXT-01/EXT-02 / PLG-10 executable terminal direction; §38 | PARTIAL → PARTIAL; policy only, no closure | Audit and current native extension contract notice | Pinned Pi/Pi Web factory/render/input/disposal owners inspected; docs/diff and independent inventory PASS; no runtime changes or new runtime receipt | User approves native executable terminal components and Web headless adaptation, not Pi imports; API details and host implementation remain pending. Global17/56 closed/39 open unchanged |

| 2026-11-24 | PLG-10 / EXT-01 native component Core lifecycle; §39 | PARTIAL → PARTIAL; primitive delivered, no criterion closure | Core terminal-component lifecycle/root export, existing public consumer, focused lifecycle tests and AI contracts | First four files34 PASS; strengthened final four files35 PASS, workspace/parity types/docs/diff/inventory PASS | Explicit executable factory/render/input/completion/disposal, immutable frames, owner/operation abort and late factory cleanup. Outside-checkout copied emitted Core/declarations are separate from real terminal/Web and genuinely installed package evidence; host integration remains pending |

| 2026-11-24 | PLG-10 native command/tool component ownership; §40 | PARTIAL → PARTIAL; no closure | Core requester contract, registry generation/invocation binding, existing emitted consumer and new focused owner scenarios | First six files57 PASS; strengthened final six files58 PASS, workspace/parity types/docs/diff/inventory PASS | Registered commands/tools retire on unload/settlement; tool/caller abort and independent owners proved. No default host/HTTP/PTY/browser or other hook-context claim; Web idle-command admission requires user decision before changing the existing active-run policy |

| 2026-11-24 | PLG-10 terminal adapter and approved Web idle admission; §41 | PARTIAL → PARTIAL; no closure | CLI shared interaction/component FIFO, real TTY context forwarding/resize, Core hook ownership, existing unit/PTY/installed fixtures and AI contracts | Missing CommandContext typing and optional hook-context patch compiler failures each reproduced before correction; final eight files161 PASS, two genuine installed PTYs PASS, workspace/parity types/docs/diff/inventory PASS | Real commands/direct/model tools, resize, framed paste, cancel/stop/disposal and restored model-tool draft on both hosts. Web idle UI is now approved, not implemented by this lot; no headless HTTP/browser receipt |

| 2026-11-24 | PLG-10 / EXT-01 headless delivery and closure; §42 | Both PARTIAL → DONE for approved native scope; EXT-02 stays PARTIAL | Core headless operation/DTOs/shared filter, Server command/input/stream/lifetime, Web lazy component keyboard/view guards and existing owning/browser/emitted fixtures | Browser first/frozen reprise each1 PASS/1 FAIL from selecting rather than submitting a palette command; corrected Send journey passes. Final27 files404 PASS, workspace/parity types PASS, two installed PTYs PASS, three Chromium PASS/zero retries, docs/diff/independent inventory PASS | Zero-model idle UI and real model-tool UI, fresh allowed roots/trust, stale input/batches, passive frames, disconnect/delete/reload/stop, cold inert browser reconstruction and complete requirement map. Global19/56 closed/37 open; no Pi import/ABI or universal parity claim |

| 2026-11-25 | PLG-11 approved publisher-note policy and passive Core reader; §43 | ABSENT → PARTIAL; no closure | Core bounded parser/read API/DTOs, five service cases, seven parser cases and existing emitted consumer; AI contract | Constructor/bound-fixture failures reproduced frozen before fixture correction; later TypeScript child SIGSEGV retained, full frozen replay eight files176 PASS, workspace/parity types PASS | Optional publisher text for four resource kinds, native selection/trust/paths and numeric windows; no generation/review of AiHarness notes. Seen-state and CLI/Web presentation remain open; no new HTTP/browser/installed credit. Global19/56 closed/37 open,21 PARTIAL/four ABSENT/12 TO BE DEFINED |

| 2026-11-25 | PLG-11 seen-state and actual CLI/HTTP/Web closure; §44 | PARTIAL → DONE for approved native publisher-note lifecycle | Core state/status/init/receipt ack and public DTOs, CLI both TTY hosts, authenticated Server routes, inert Settings panel and existing native fixtures | Final15 files241 PASS, workspace/parity types PASS, two Chromium/zero retries; original failed fixtures, cold-modal attempts, unexplained500 and missing legacy startup marker remain separate | Every approved policy has independent Core/CLI/HTTP/browser evidence. No authoring/generation/human review of AiHarness notes, remote assets, compatibility adapter or new pack/install claim. Global20/56 closed/36 open;20 PARTIAL/four ABSENT/12 TO BE DEFINED |

| 2026-11-26 | EXT-02 effect reconciliation and first host-control arbitration; §45 | PARTIAL → PARTIAL; no closure | Pinned Pi extension API/runner and Pi Web bindings versus Core registry/context/provider guard, CLI/RPC/Server context factories, session manager and runtime; existing host receipts reconciled | Five complete existing owner files45 PASS in Docker; documentation/diff and independent inventory checked for this report | Distinguish actual native effects, static boundaries and missing evidence. No new tests, product edits, policy approval or accepted gap; first decision concerns session-scoped message/run control rather than a global process/controller grant. Global20/56 closed/36 open |

| 2026-11-26 | EXT-02 approved option A, Core scoped host-control primitive; §46 | PARTIAL → PARTIAL; no closure | Native scope/message/result API/root exports; registered command/tool/hook ownership, caller/unsubscribe fencing and captured authority; public copied emitted consumer | Initial61 PASS/one public-consumer failure reproduced frozen (null-prototype JSON copy versus plain-message assertion); final nine complete files114 PASS, workspace/parity types PASS | Bounded own-data immutable messages, fresh authorization/cancellation, exact context scope and stale-generation refusal. No actual CLI/RPC/HTTP/browser injection/model/queue/stop or installed claim; other §45 powers remain unapproved. Global20/56 closed/36 open |

| 2026-11-26 | EXT-02 approved active selection, detached runtime/Server-Web; §53 | PARTIAL → PARTIAL; no closure | Native configured selection policy, live provider/thinking/declarations/images, owned canonical Web refresh; reused HTTP, compiled Server and real browser owners | Docker16 complete files170 PASS, workspace/parity types and four real Chromium PASS; failed builds/red regressions and exact correction receipts retained in §53 | Session-only model/thinking, ephemeral admitted-tool subset, no credential/default writes or new §45 authority. Global20/56 closed/36 open |

| 2026-11-26 | EXT-02 explicit admitted deferred tools; §54 | PARTIAL → PARTIAL; no closure | Shared passive/activation loadout, native host consumers, no-tools model policy and existing compiled/browser/installed probes | Final Docker15 files261 PASS, workspace/parity types, four genuinely installed consumers and one real Chromium PASS; earlier failed receipts retained | Hidden/codemode-only boundaries and existing activation cap preserved. Other closure families need §55 decisions; global20/56 closed/36 open |

| 2026-11-26 | EXT-02 selected physical provider identity and ordinary fallback; §56 | PARTIAL → PARTIAL; no closure | Preserve an admitted provider absent explicit selection; retain actual selected-turn identity for persistence/accounting; reuse existing HTTP and compiled Server owners | Frozen old-owner regression reproduced; final20 complete files299 PASS, workspace/parity types and one real Chromium PASS; docs/hash/inventory checked | No new provider registration, overlay, transport interception or credential/default authority. §55 decisions remain pending; global20/56 closed/36 open |

| 2026-11-26 | EXT-02 selected image preparation combinations; §58 | PARTIAL → PARTIAL; no closure | Ordinary queued images follow selected model/provider limits in Core, HTTP and RPC; existing emitted TLS RPC image probe selects a configured physical destination and preserves prepared history/restart | Six complete files37 PASS, workspace/parity types; initial EOF-withdrawal fixture failure retained and corrected only by keeping its RPC channel live until settlement; four hashes/docs/inventory checked | Tests only, no product/API/authority change. No rich extension-message, image-selection browser or installed claim; global20/56 closed/36 open |

| 2026-11-26 | EXT-02 cached admitted MCP selection and absent-model state; §59 | PARTIAL → PARTIAL; no closure | Existing real stdio/HTTP owner now selects/executes a deferred resource operation; passive default-model reads omit absent JSON fields and do not prepare MCP or start work | Frozen omitted-model red case; final15 complete files127 PASS, workspace/parity types and one real Chromium regression PASS; hashes/docs/inventory checked | No immediate registration activation, credential/default write, broader JSON acceptance or unverified host credit. Global20/56 closed/36 open |

| 2026-11-27 | EXT-02 remaining native-equivalence authority approved; §60 | PARTIAL → PARTIAL; approval is not closure | User replied “comme Pi” after the eight-lot decision table and explicit full-versus-expurgated authentication-header choice | Decision recorded; no runtime/closure credit from permission alone | All eight lots authorized, including assembled auth-header reading/mutation; no repeated arbitration of the same scope, no credential/default writes, browser plugin code or global Server termination |
| 2026-11-27 | EXT-02 scoped provider overlays/live publication; §69 | PARTIAL → PARTIAL; no closure | Registry-local explicit builtin shadows, exact native-base restoration, current native host maps and caller-owned SDK graph; no global factory/default/credential-store write | Fourteen complete files234 PASS; workspace/parity types, five genuinely installed probes and real Chromium PASS | Actual native model output/live catalogue/selection/removal, pending dispatch and retired-generation fencing, Node-free passive metadata and distinct emitted/copy/packed/browser evidence; OAuth/auth/physical-wire combinations and other families still open. Global20/56 closed |
| 2026-11-27 | EXT-02 source-aware user-input preflight; §68 | PARTIAL → PARTIAL; no closure | Ordered owned text/images transform/handled before model/run/user append through native Main/RPC/HTTP/Web/SDK | Fourteen complete files136 PASS; types, five genuine installed probes and one real Chromium PASS | Actual supported/omitted image policies, zero-run handled input, queues, source/delivery, literal dispatch and SDK durable bytes; remaining finite closure checklist below. Global20/56 closed |
| 2026-11-27 | EXT-02 native RPC operator shell; §67 | PARTIAL → PARTIAL; no closure | Private operator origin through original workspace/tool pipeline, scoped replacement and separate admission/run lifetimes | Eleven complete files137 PASS; types, four installed and one real Chromium PASS | Real memory/durable RPC, pending EOF/unsubscribe cancellation, physical process/stream, cold journal, retained-sink withdrawal; source/image/handled input remains open. Global20/56 closed |
| 2026-11-27 | EXT-02 owned Main/Web operator shell; §66 | PARTIAL → PARTIAL; no closure | Actual replacement operations/streaming without local fallback, native journal/deadline/redaction retained | Eight complete files60 PASS, types, real Chromium/four installed PASS; prior same-image worker SIGSEGV and deadline red retained | Main regular/fullscreen and Web/compiled Server effects; RPC operator bash and source/image/handled input remain open. Global20/56 closed |
| 2026-11-27 | EXT-02 passive owned activity; §65 | PARTIAL → PARTIAL; no closure | Immutable scoped agent-idle/queue counts through native controls, no discovery/preparation/mutation | Twelve complete files132 PASS; types, four genuine installed consumers and one real Chromium PASS | Actual cached state in commands/tools, caller/generation/scope retirement; richer metadata and lifecycle combinations remain open. Global20/56 closed |
| 2026-11-27 | EXT-02 native rich host sends; §64 | PARTIAL → PARTIAL; no closure | Bounded owned text/image blocks through real host preparation/persistence/queues; static worker bootstrap fixes Node string-input embedding | Sixteen complete files168 PASS; scope types PASS; four installed and two Chromium journeys PASS with original failures preserved | Real provider image input/custom provenance, selected target and no quiet billing; no persistent-render/whole-family or global EXT-02 closure. Global20/56 closed |
| 2026-11-27 | EXT-02 rich custom Core/SDK foundation; §63 | PARTIAL → PARTIAL; no closure | Optional owned custom-entry blocks, shared inert admission and ordinary initial/queued image preparation | Fifteen complete files299 PASS; workspace/parity types PASS; copied emitted public declarations/runtime included | No rich CLI/RPC/HTTP/browser/installed host-send credit; no quota/default/auth/discovery expansion. Global20/56 closed |
| 2026-11-27 | EXT-02 explicit scoped MCP refresh; §62 | PARTIAL → PARTIAL; no closure | Owned optional capability, normal MCP admission, no fake model turn; captured active policy remains authoritative | Seventeen complete files195 PASS; types, four genuine installed consumers and one real Chromium PASS | Actual stdio effects across native hosts; failed fixture and initial active-policy regression preserved. Global20/56 closed |
| 2026-11-27 | EXT-02 explicit codemode-tool promotion; §61 | PARTIAL → PARTIAL; no closure | Shared loadout explicit promotion, ordinary host availability and existing HTTP/emitted/installed/browser probes | Fifteen complete files174 PASS; four genuine installed consumers PASS; types/browser replay PASS with original SIGSEGV/500 attempts preserved | Search/branch restoration alone never promotes; hidden/allowlist/exclusion/codemode-only and activation cap remain authoritative. Global20/56 closed/36 open |

## 7. Glossary and Prefixes

| Prefix/term | Scope |
|---|---|
| FILE-* | File transfer, decoding and reader fidelity |
| DATA-* | Shared metadata, durability and reconnect state |
| TOOL-* | Tool selection, script budgets and resource installation |
| MiB / KiB | Binary sizes: 1,048,576 / 1,024 bytes; not decimal MB/KB |
| Handler limit | A limit visible in a specific source owner; not proof of end-to-end ingress capacity |
| Physical request | Actual provider operation; not merely a logical agent turn or configured UI setting |
| TERM-* | Terminal editing, navigation, rendering and protocols |
| MOD-* | Providers, local model management and economics |
| SES-* | Sessions, relations, branches and store interoperability |
| EXT-* | Executable resources, extension UI and compatibility |
| RUN-* | Launch/update/SDK composition and operational policy |
| CHAT-* | Conversation presentation and inspection |
| PREF-* | Locale/preferences decisions |
| SEC-* | Security/credential/access boundary decision |
| BASE-* | Specialized prefix for bounded source-confirmed shared capabilities |
| PLG-* | Plugin distribution, lifecycle and equivalent application-impact verification through native APIs |
| Native alternative | Similar user outcome under AiHarness's own contract; not binary or behavioral equivalence |
| Static evidence | Inspected code/configuration; test presence is not an executed validation result |

## 8. Source and Existing-Coverage Register

Paths below are literal evidence references in the repositories pinned in §1. They are not links to temporary clones. Test paths identify reusable owners; only the exact later plugin scopes in §6 carry fresh executed evidence.

| Key | Concrete evidence |
|---|---|
| P1 | P `packages/coding-agent/docs/settings.md`, `docs/slash-commands.md`, `src/modes/interactive/interactive-mode.ts`; `packages/tui/src/terminal.ts` (protocol negotiation and OSC progress/status) |
| P2 | P `packages/coding-agent/docs/{cli,sessions,session-format,extensions,packages}.md`, `src/core/slash-commands.ts` |
| P3 | P `packages/coding-agent/docs/llama-cpp.md`; `packages/coding-agent/src/cli.ts` and `packages/coding-agent/src/extensions/llama/` for router/host composition |
| P4 | P `packages/coding-agent/src/core/{sdk,settings-defaults,radius,cache-warmer,session-manager}.ts`; `packages/coding-agent/docs/{sdk,models,providers}.md` |
| W1 | W `README.md`, `package.json`, `lib/session-reader.ts`, `lib/session-reader-external-write.test.mjs` |
| W2 | W `docs/adr/0007-side-sessions.md`, `lib/{side-session,session-family,session-fork}.ts`, `lib/side-session.test.mjs`, `components/SessionChatPanel.tsx`, `app/api/sessions/[id]/fork/route.ts` |
| W3 | W `lib/{provider-usage,provider-usage-ids}.ts`, `lib/provider-usage.test.mjs`, `components/ProviderUsageSummary.tsx`, `app/api/provider-usage/query/route.ts` |
| W4 | W `lib/{worktree,llama-cpp.integration,model-runtime.integration}.test.mjs`; implementation `lib/worktree.ts`, `lib/subagent-runtime.ts`, `components/ProjectWorktreePicker.tsx`, `app/api/worktrees/route.ts` |
| W5 | W `lib/{rpc-manager,custom-ui-terminal,mcp-host,skills-service}.ts`, `lib/rpc-manager-extension-ui.test.mjs`, `components/ExtensionWidgets.tsx` |
| W6 | W `bin/`, `lib/pi-web-cli-commands.test.mjs`, `lib/app-update.ts`, `README.md` command inventory |
| W7 | W `components/{FileViewer,MarkdownBody,PlantUmlBlock,MermaidBlock}.tsx`, `lib/plantuml.ts`, `components/FileViewer.test.mjs` |
| W8 | W `components/{SystemPromptPanel,ToolDefinitionsPanel,DebugPanel,ChatWindow}.tsx`, `lib/exact-system-prompt.ts`, `app/api/sessions/[id]/context/route.ts` |
| W9 | W `lib/{web-auth,request-security,provider-credential-store,web-push}.ts`, `lib/web-auth.test.mjs`, `public/` |
| A1 | A `packages/cli/src/tui/{terminal-settings,editor-state,fullscreen-input,fullscreen-ui}.ts`, `packages/cli/src/utils/terminal-actions.ts`; `docs/ai/topics/terminal-contract.md`; existing `packages/cli/src/cli/session-navigation-pty.test.ts` and keybindings process tests |
| A2 | A `packages/cli/src/commands/handler.ts` (native session commands and temporary `/share`), `handler.test.ts`, `packages/cli/src/utils/session-export.ts` |
| A3 | A `packages/core/src/providers/index.ts` (`LocalProvider`), `packages/core/src/agent/provider-turn.ts` (warming fallback), `packages/server/src/runtime/provider-registry.ts` (retired Radius filtering) |
| A4 | A `packages/server/src/api/{agent-routes,model-routes,provider-registry-routes}.ts`; capabilities returns configured prompt whereas run startup calls `resolveInstructionPrompt` |
| A5 | A `packages/web/src/components/ChatView.tsx` (capabilities, statistics and edit staging), `packages/core/src/sessions/{session-manager,session-context-state,session-accounting}.ts`; `e2e/{conversation-live,sessions,session-row-copy-live}.spec.ts` |
| A6 | A `packages/core/src/{index,public-api-version}.ts`, `packages/core/src/sdk/{agent-session,resource-loader}.ts`, `packages/core/src/extensions/extension-registry.ts`; `docs/ai/topics/native-extension-contract.md`; `packages/server/src/api/plugin-routes.ts`, `skill-routes.ts`; `e2e/extension-execution-live.spec.ts` |
| A7 | A `packages/web/src/components/{WorkspacePanel,DocumentPreview,PdfPreview,MarkdownContentRenderer,LanguageSelector,PwaStatus}.tsx`, `packages/server/src/api/{file-routes,docx-preview}.ts`; `e2e/{workspaces,settings-validation-locales}.spec.ts` |
| A8 | A `packages/server/src/api/{workspace-routes,mcp-routes,subagent-routes,push-routes}.ts`; `packages/web/src/components/{McpSettings,SubagentPanel,Sidebar}.tsx`; `e2e/{subagent-lifecycle-live,terminal-lifecycle-live}.spec.ts` |
| A9 | A `packages/server/src/{web-cli,web-cli-options}.ts`, `packages/core/src/sdk/resource-loader.ts`; `tests/functional-parity/installed-executable.test.ts` |
| A10 | A `packages/core/src/security/credential-store.ts`, `packages/server/src/security/`, `docs/ai/topics/native-security-contract.md`, `packages/server/src/api/credential-privacy-http.test.ts` |

### Plugin implementation source register

These references were inspected for PLG-01–PLG-11. Fresh runtime credit is limited to the exact executed scopes in §6; upstream source/tests were not executed. No real registry plugin compatibility certificate is claimed.

| Key | Concrete source / existing coverage |
|---|---|
| K1 | A `packages/core/src/plugins/plugin-service.ts:547–613`, Core `extensions/module-manifest.ts`; P `packages/coding-agent/src/core/package-manager.ts` `collectPackageResources`, `core/pi-manifest.ts`; Core `plugins/plugin-service.test.ts`, `extensions/module-manifest.test.ts` |
| K2 | A Core `plugins/plugin-service.ts:235–328,1358–1390`, Server `api/plugin-routes.ts:63–73`; P `packages/coding-agent/docs/packages.md` source examples and Core `package-manager.ts` source/ref resolution; existing Core parser/Git fixture tests |
| K3 | A CLI `cli/extension-startup.ts:26–35`, `index.ts:512–552,788`, Server `runtime/services.ts:186–192`, Core `config/agent-settings.ts` accepted `packages`/`autoload` fields; P Core `package-manager.ts:1461–1570`, `docs/packages.md` startup/temporary-source lifecycle |
| K4 | P Core `package-manager.ts:1945–1976` (`dedupePackages`); A Core `plugins/plugin-service.ts:875–879,1236–1276,1643`, `extensions/extension-registry.ts:991` collision refusal |
| K5 | A Core `plugins/plugin-service.ts:1358–1379`, `plugins/package-command.ts`; P Core `package-manager.ts:2030–2083`; native Core `plugins/{npm-source-override,npm-argv-admission,package-command}.test.ts` |
| K6 | W `app/api/plugins/route.ts:42–185` (`setPackagesDisabled`, filtered bulk refusal); A Core `plugins/plugin-service.ts:908–1047`, Web `components/PluginSettings.tsx` group state/reload-pending; Core group activation tests |
| K7 | A Core `plugins/plugin-service.ts:1173–1208`, Server `api/plugin-routes.ts:211–258`, `runtime/services.ts:386–443`, CLI extension loader and RPC composition; W `app/api/plugins/route.ts:516–519` runtime invalidation; Server `api/extension-execution-http.test.ts`, native loader tests |
| K8 | W `app/api/plugins/route.ts:325–360` (`readPlugins`, missing-source skip); A Core `plugins/plugin-service.ts` catalogue/inventory, Server `api/plugin-routes.ts:103–122`, CLI standalone `cli/package-command.ts`; first focused native Docker lot |
| K9 | A Core `plugins/plugin-service.ts:858–905,1049–1153` (install/remove/update/updateAll), `plugin-service.test.ts` staged npm/Git/rollback tests; P Core `package-manager.ts` install/reconciliation/update methods |
| K10 | A Core `extensions/{extension-registry,native-module-alias,typescript-module}.ts`, `docs/ai/topics/native-extension-contract.md`; P `packages/coding-agent/src/core/extensions/types.ts` API/event signatures; W `lib/rpc-manager.ts` component adapter |
| K11 | P `packages/coding-agent/docs/packages.md:80–98`, Core package changelog handling; baseline A Core plugin state fields and CLI `tui/terminal-settings.ts` stored-only changelog fields. §§43–44 add native Core parser/state/status/receipt APIs, public DTOs/copied emitted consumers, CLI terminal/headless guards, authenticated plugin routes and inert Settings/browser lifecycle coverage |

### Detailed source anchors and existing coverage

`P`, `W`, `A` refer to §1. Line ranges refer to pinned product source, not this documentary working tree. Tests in the original two-pass register below have no new execution credit unless explicitly included in the later plugin commands in §6. Brace groups expand to files in the same directory.

| Key | Observed source anchors | Existing owners to reuse for future verification |
|---|---|---|
| E1 | W `app/api/files/[...path]/route.ts:40–44`; A `packages/server/src/api/file-routes.ts:22–28,580–610` | W `lib/file-upload.test.mjs`; A `e2e/workspaces.spec.ts`, `packages/server/src/api/file-preview-http.test.ts` |
| E2 | W `lib/file-types.ts:1–4`, `lib/text-preview.ts:1–88`, `components/FileViewer.tsx:2020–2045`; A `packages/server/src/api/file-routes.ts:327–365` | W `lib/{text-preview,text-preview-utf16}.test.mjs`; A `packages/server/src/api/file-preview-http.test.ts` |
| E3 | W `components/FileViewer.tsx:2065–2077`; A `packages/web/src/components/WorkspacePanel.tsx:703–733` | W `lib/html-sandbox-polyfill.test.mjs`, `components/FileViewer.test.mjs`; A `e2e/workspaces.spec.ts` |
| E4 | W `app/api/files/[...path]/route.ts:558–586`, `components/FileViewer.tsx:1270–1280`; A `packages/server/src/api/docx-preview.ts:10–76`, `packages/web/src/components/DocumentPreview.tsx` | A `packages/server/src/api/{docx-preview.test,file-preview-http.test}.ts`; W `components/FileViewer.test.mjs` |
| E5 | W `app/api/files/[...path]/route.ts:46–87`; A `packages/web/src/components/WorkspacePanel.tsx:738–750` | W `lib/prism-languages.test.mjs`; A `e2e/workspaces.spec.ts` |
| E6 | W `lib/session-ui-state-shared.ts:33–91`, `lib/session-ui-state.ts:15–25`; A `packages/server/src/runtime/sidebar-state.ts:8–42`, `packages/web/src/store/session-store.ts:992–998` | W `lib/{session-ui-state,unread-markers}.test.mjs`; A `packages/server/src/api/sidebar-http.test.ts`, `e2e/sidebar-organisation-live.spec.ts` |
| E7 | W `lib/session-ui-state.ts:27–48,100–110` and its parse/recovery/write implementation; A `packages/server/src/runtime/sidebar-state.ts:59–118` | W `lib/session-ui-state.test.mjs`; A `packages/server/src/runtime/sidebar-state.test.ts` |
| E8 | W `lib/agent-event-stream.ts:290–350`; A `packages/core/src/agent/events.ts:124–205`, `packages/server/src/api/agent-routes.ts` SSE handlers | W `lib/agent-event-stream.test.mjs`; A `packages/core/src/agent/events.test.ts`, `e2e/conversation-live.spec.ts` |
| E9 | P `packages/coding-agent/src/core/settings-manager.ts:94–104`, `packages/coding-agent/docs/cli.md:121–130` (distinct from stored Tools settings); A `packages/cli/src/cli/tool-selection.ts:19–31,65–116` | A `packages/cli/src/cli/tool-selection.test.ts`, installed CLI owners under `tests/functional-parity/` |
| E10 | P `packages/coding-agent/src/extensions/codemode/execute.ts:49–90`; W `lib/codemode-workers.ts`; A `packages/core/src/config/codemode-limits.ts:1–12`, `packages/core/src/tools/codemode.ts:40,100–151` | W `lib/codemode-workers.test.mjs`; A `packages/core/src/tools/codemode.test.ts` |
| E11 | W `app/api/skills/install/route.ts:21–58`; A `packages/server/src/api/skill-routes.ts:85–103`, `packages/server/src/runtime/skill-registry.ts:30–39,140–160` | W `lib/skill-updates.test.mjs`; A `packages/server/src/runtime/skill-registry.test.ts` |
| E12 | W `lib/rpc-manager.ts:234–256,563–595`, `app/api/agent/[id]/lease/route.ts`; A `packages/server/src/runtime/{services,runtime-lifecycle}.ts`, `packages/core/src/agent/runtime.ts` | W `lib/{rpc-manager-idle-timeout,rpc-manager-subagent-idle,session-reader-external-write}.test.mjs`; A `packages/server/src/runtime/runtime-lifecycle.test.ts` |
| E13 | W `lib/rpc-manager.ts:1589–1615`; A `packages/core/src/agent/runtime.ts:557–573,616–638` | W `lib/rpc-manager-stop-queue.integration.test.mjs`; A `packages/core/src/agent/runtime-settlement.test.ts`, `packages/cli/src/cli/interactive-settlement-process.test.ts` |
| E14 | P `packages/coding-agent/src/core/settings-defaults.ts:18–25`; A `packages/cli/src/index.ts:1816–1817`, `packages/server/src/api/agent-routes.ts:450–480`, `packages/core/src/agent/runtime.ts:765` | A `packages/cli/src/cli/run-contract-process.test.ts`, `packages/server/src/api/run-admission-http.test.ts`, `e2e/conversation-live.spec.ts` |
| E15 | P `packages/coding-agent/src/core/settings-defaults.ts:61`; A `packages/core/src/agent/provider-turn.ts:466` | A `packages/cli/src/cli/cache-notices-process.test.ts`, `packages/server/src/api/cache-notices-http.test.ts`; fuller native warming owners should be selected for a behavior change |
| E16 | P `packages/coding-agent/src/core/settings-manager.ts:846–891`, `settings-defaults.ts:9–13`; A `packages/core/src/config/agent-settings.ts:847–858` | A `packages/core/src/sessions/session-compaction-policy-settings.test.ts`; no fresh runtime credit |
| E17 | W `lib/rpc-manager.ts:1643–1660`; A `packages/server/src/api/agent-routes.ts:305–327,439–465`, `packages/web/src/components/ChatView.tsx:1992–2010` | W `lib/exact-system-prompt.test.mjs`; A `packages/cli/src/cli/context-settings-process.test.ts`, `e2e/conversation-live.spec.ts` (new HTTP/browser prompt-stage assertions would still be needed) |
| E18 | W `lib/side-session.ts:15–111`, `docs/adr/0007-side-sessions.md`; A `packages/core/src/sessions/{session-manager,session-accounting}.ts`, `packages/server/src/api/session-copy-request.ts` | W `lib/side-session.test.mjs`; A `packages/core/src/sessions/{session-accounting,session-row-copy}.test.ts`, `e2e/session-row-copy-live.spec.ts`; no native side-chat scenario claimed |

## 9. Scoped API-Family Mapping

This maps only APIs material to the findings, not endpoint compatibility. AiHarness subrouters use the mount prefixes in `packages/server/src/index.ts`.

| Function | Pi Web contract | AiHarness counterpart / distinction |
|---|---|---|
| User-driven detour | `POST /api/sessions/[id]/fork` with `side: true` | Native copy/fork facilities exist; no side relation/flag contract established (SES-02) |
| Account quota/balance | `POST /api/provider-usage/query` | No equivalent found in inspected native provider API (MOD-02) |
| Prompt/context | `GET /api/sessions/[id]/context`, agent debug route | Native `GET /api/agent/sessions/:sessionId/capabilities` and session context APIs; snapshot semantics require CHAT-02 review |
| Worktrees | `GET/POST/DELETE /api/worktrees` | Native `/api/workspaces/worktrees` GET/POST/DELETE with capability/trust controls; BASE-03 |
| MCP | `/api/mcp`, `/api/mcp/test`, `/api/mcp/sign-in` | Native MCP status/Test/OAuth/preview/actions; different payloads, not wire compatibility |
| Subagents | `/api/subagents/profiles`, `/settings`, `/[id]` | Native subagent profiles/settings/runs and stop/acknowledge; different run contract |
| Files | `/api/files/[...path]` | Native file subrouter and document-preview handling; all paths retain WorkspaceManager/trust authority |

### Detailed API/contract distinctions

| Surface | Pi Web / Pi contract | AiHarness contract under review |
|---|---|---|
| File upload/read | `/api/files/[...path]` request types and multipart upload | `/api/files` subrouter in `packages/server/src/index.ts`, content/upload/document routes in `file-routes.ts`; different payload/limit/encoding contracts |
| Shared read metadata | `/api/sessions/ui-state` and `read` action | Also `/api/sessions/ui-state`, but native family/project persistence plus browser session-store read flags; matching route name does not establish a shared read-receipt payload |
| Selected-session retention | `POST /api/agent/[id]/lease` | Detached runtime/service ownership; not the Pi wrapper lease contract |
| Stop/replay | Pi Web `abort` command and `connected` streaming snapshot | Native stop acknowledgement plus sequenced events and canonical state; durable terminal settlement separate |
| Skills install | `/api/skills/install` executing external skills CLI | Native skill registry install subroute, explicit scope and SHA-256 download contract |

## 10. Follow-up Validation Boundary

Before any implementation, reuse existing owners in §8 and state the exact uncovered behavior. Add synthetic loopback tests only; do not introduce personal credentials or real-account opt-ins. Preserve separate emitted/installed CLI, real HTTP and browser evidence where those boundaries differ. Runtime work must follow the Docker validation matrix in `docs/ai/project-map.md`; focused verification does not rerun or supersede historical whole-platform gates.

## 11. Application-Impact Verification — Step 1: Tools, Commands and Hooks

**Historical pre-change receipt:** this section records the initial verification and installed-runner failure. The user subsequently approved both identified policy changes; §12 supersedes the former implementation/arbitration outcome, not the historical command results.

### Scope, baseline and missing evidence

The user approved verification first, arbitration of demonstrated differences second, and only then a focused implementation. This lot evaluates native plugin effects, not loading Pi plugins. Production source remains pinned to §1; the candidate adds assertions only in:

- `packages/cli/src/cli/fixtures/extension-execution-probe.mjs`;
- `packages/core/src/extensions/extension-registry.test.ts`;
- `packages/server/src/api/extension-execution-http.test.ts`.

Existing coverage already exercised registration, hook ordering/veto, output/result replacement, custom continuations, CLI modes, native RPC commands and real HTTP. The precise missing evidence was explicit physical-provider receipt of transformed user context, physical-tool receipt of transformed arguments, preservation of the original persisted user message, and a call-count assertion that a veto prevents a second tool execution. Existing scenarios were strengthened for those assertions; no redundant new harness, real-account mode or speculative product fix was added.

The initial unchanged seven-file lot passed 39 tests. The strengthened same seven-file lot also passed 39 tests; these are before/after results, **not 78 distinct cases**.

### Observed native effects and evidence boundaries

These are scoped receipts for EXT-02/PLG-10, not additional §3 criteria and not closure of whole-plugin equivalence.

| Effect | Native evidence | Pi/Pi Web comparison and limit |
|---|---|---|
| Add a callable model tool | CLI fixture registers a synthetic provider/tool, the provider requests that tool, the tool executes and its accepted result reaches later model calls. Exercised in print/JSON/RPC and regular/fullscreen PTYs; HTTP scenario independently executes a loaded disk extension | P `extensions/types.ts` tool registration and runner tool dispatch provide the analogous effect. Different declaration types are not a missing capability; upstream runtime was not executed |
| Add an application command | `rpc-extension-ui-process.test.ts` dispatches loaded `/ui-open` and `/ui-update` through the emitted RPC CLI; `session-notice-process.test.ts` invokes a native command through the actual built Server HTTP endpoint during/after completed, failed and stopped runs | W `lib/rpc-manager.ts` exposes registered Pi commands and dispatches extension command input through Pi. This lot does not certify regular/fullscreen command menus, completion or browser command-palette behavior |
| Transform provider context without rewriting history | Strengthened CLI/HTTP scenarios require the provider to receive `MODEL_ONLY:initial` / `MODEL_ONLY:review`, while raw JSONL entries retain `initial` / `review` and contain no `MODEL_ONLY:` marker | P runner `emitContext` / `context_with_system` transform request-time messages. The native test proves user-text projection, not every system/history/media transform or provider wire codec |
| Transform tool arguments and result | `before:tool` supplies `HOOK_INPUT`; the real synthetic tool returns that value; `before:tool:result` refuses the scenario unless it sees it, then replaces it with `REPLACED_RESULT` / `REPLACED`, which a subsequent provider call must see | P runner `emitToolCall` permits input mutation/blocking and `emitToolResult` permits result replacement. The native tests prove actual use, not only registration or hook invocation |
| Veto a tool and withdraw stale hooks | Registry test now explicitly requires one execution after a successful call followed by a vetoed call. Execution-hook tests cover order, cancellation, ignored callback retirement/unload and late registration refusal | No native absence is demonstrated for ordinary gating. Host-specific nested-call and arbitrary executable side-effect revocation are outside this narrow receipt |
| Influence continuation/publication | Existing CLI/HTTP/SDK scenarios replace the accepted assistant answer, append a bounded custom follow-up and preserve authentic nine-token/six-token usage rather than forged details; only one logical settlement is published | P has actionable turn/settlement boundaries. This lot does not establish identical event ordering, budgets or all failure semantics |

### Identified differences and subsequent user arbitration

The native restrictions below are exercised by tests and traced to owning production code. The upstream side is **source-observed**, not a fresh side-by-side runtime reproduction.

| Question | Source-backed pre-change difference | Accepted direction, implemented in §12 |
|---|---|---|
| May result hooks rewrite internal metadata/accounting? | P `packages/coding-agent/src/core/extensions/runner.ts:1201–1258` allows result handlers to replace `details` and `usage` as well as visible result fields. A `execution-hooks.test.ts` rejects forged details/authority; native loop extracts authenticated metadata before applying bounded result projection. Plugin-authored structured content is a different channel | User chooses Pi behavior: allow details and normalized tool usage overrides, including their persistence/accounting effect; keep execution-capability provenance distinct |
| What happens if a result-transform hook throws or returns invalid data? | P `emitToolResult` catches handler errors, emits diagnostics and continues; A `agent/tool-loop.ts:354–378` converts rejected/vetoed result transformation into an error result. Native registry/SDK tests confirm strict refusal and retained authentic accounting, not an untested claim that every hook always aborts a run | User chooses Pi behavior: diagnose failed handlers, retain the last valid result and continue later result handlers; other hook kinds and explicit veto/cancellation are unchanged |

### Executed validation and open boundary

| Command / scope | Result | What it establishes |
|---|---|---|
| `make test TEST_ARGS='packages/core/src/extensions/extension-registry.test.ts packages/core/src/extensions/execution-hooks.test.ts packages/core/src/sdk/execution-hooks.test.ts packages/cli/src/cli/extension-execution-process.test.ts packages/cli/src/rpc/rpc-extension-ui-process.test.ts packages/server/src/api/extension-execution-http.test.ts packages/server/src/api/session-notice-process.test.ts'` | PASS before and after strengthening: 7 files, 39 tests per run | Native registry/SDK controls, emitted print/JSON/RPC/PTY paths, emitted RPC commands and real source/built-Server HTTP boundaries. Synthetic providers/credentials only |
| `make typecheck` | PASS | Docker workspace and parity TypeScript checks on the strengthened candidate; test image also builds the four workspaces |
| `make test TEST_ARGS='tests/functional-parity/installed-executable.test.ts -t "owns native extension execution hooks outside the checkout"'` | FAIL: `Segmentation fault (core dumped)`, Make Error 139 after Vitest RUN; no individual test result published | The independently installed/outside-checkout boundary is **unqualified**. Not converted into five passing installed modes, not retried, not attributed to a compiler/product/test cause without evidence |

No full unit suite, complete parity suite or browser suite was run in this lot. The installed-runner failure remains open; passing emitted modes do not replace installed evidence. At that checkpoint, **Step 1 remained IN PROGRESS at that boundary**, even though the native seven-file lot passed. The later §12 installed subset is separate new-candidate evidence, not a diagnosis or retrospective pass for this failed command. These results do not supersede earlier failed gates or diagnose their cause.

**Implementation outcome:** no missing core effect or runtime bug requiring a product correction was reproduced in the tested tools/commands/hooks scope. The focused delivered change is stronger acceptance evidence. The two policy differences were subsequently approved and implemented in §12; UI, detailed session-control equivalence and broad package lifecycle remain separate next lots. Do not turn 39 passing native tests into an all-plugin, all-host or upstream compatibility certificate.

## 12. Approved Tool-Result Alignment with Pi

The user explicitly chose Pi behavior for both §11 differences on 2026-11-23. This is a bounded implementation under EXT-02/PLG-10; those parent criteria remain PARTIAL because other capabilities remain open. The historical installed-runner SIGSEGV stays undiagnosed; a passing later candidate does not retrospectively repair that command.

### Delivered semantics

- `before:tool:result` accepts a partial native result, including inert JSON `details` bounded to 256 KiB and normalized `TokenUsage`. Omitted/undefined fields retain the preceding value. Replacing content clears stale structured content unless supplied again. This follows the inspected Pi `emitToolResult` merge behavior without introducing a foreign API adapter.
- Each handler sees a detached current result. A valid patch becomes the input to the next handler. A thrown exception or invalid patch emits a fixed `tool:error` diagnostic and keeps the last valid result while later handlers continue. Diagnostics do not expose raw thrown messages or secrets. Other execution-hook errors remain fail-closed; explicit veto and abort/unload retirement retain their native semantics.
- Accepted details persist under native `metadata.details` after redaction, not as host capability metadata. They cannot forge tool activation, a Code mode store commit, progress ownership or nested-call provenance. `details.usage` is inert metadata, not an accounting alias.
- Accepted top-level usage overrides the tool's usage for persistence, session totals and the host usage callback exactly once. Existing physical Code mode metadata remains separate. Message/provider accounting is not made editable by this change.
- CLI print/JSON/RPC/regular/fullscreen and actual HTTP fixtures now supply four tool tokens through the result hook. Three three-token model requests plus four tool tokens produce 13 persisted tokens, not the former nine; a later throwing handler leaves the accepted result intact. Public declaration fixtures cover full and metadata-only result patches.

### Implementation and focused evidence

| Owner | Changes / evidence |
|---|---|
| Core `extensions/extension-registry.ts` | Public usage/partial-result types and result-hook-only best-effort recovery |
| Core `extensions/execution-hooks.ts` | Descriptor-safe bounded result copying, usage validation and per-field patch merge |
| Core `agent/tool-loop.ts` | Initial tool usage projection, redacted detail persistence, accepted accounting override and unchanged capability provenance |
| Core `extensions/execution-hooks.test.ts`, `agent/tool-results.test.ts` | Ordered partial replacement, detached metadata, throw/invalid recovery, once-only usage and private host metadata preservation |
| Core `sdk/public-consumer.test.ts` | Real emitted public package/declaration probe accepts normalized usage/details and usage-only patches |
| Existing CLI execution fixture and Server extension HTTP test | Real loaded extension reaches provider/tool, persists details and 13-token total, survives a failed later hook, and conserves original user text/private-state separation |

Initial regression command `make test TEST_ARGS='packages/core/src/extensions/execution-hooks.test.ts packages/core/src/agent/tool-results.test.ts'` failed as expected before implementation: 4 FAIL / 35 PASS. This red result proves the formerly rejected metadata and error-continuation cases; it is not a passing gate.

The first implemented candidate passed `make test TEST_ARGS='packages/core/src/extensions/execution-hooks.test.ts packages/core/src/extensions/extension-registry.test.ts packages/core/src/agent/tool-results.test.ts packages/core/src/tools/codemode.test.ts packages/core/src/agent/image-append.test.ts packages/core/src/sdk/execution-hooks.test.ts packages/core/src/sdk/public-consumer.test.ts packages/cli/src/cli/extension-execution-process.test.ts packages/server/src/api/extension-execution-http.test.ts'`: 9 files / 98 tests. `make typecheck` passed. The existing browser journey passed through `make test-e2e E2E_ARGS='e2e/extension-execution-live.spec.ts --retries=0'`: one test; this is a regression control for loaded extensions/continuations, not new browser proof of every metadata field. A final boundary review added pre-publication enforcement of the 256-KiB details limit and an oversized-patch recovery case, so invalid detail payloads follow the same best-effort handler path rather than failing later during persistence.

### Final candidate validation

| Command / scope | Result |
|---|---|
| Same nine-file focused `make test` command above | PASS, 9 files / 99 tests, exit 0; the added oversized-detail case is the sole additional case over the first candidate |
| `make typecheck` | PASS, exit 0, all workspace/parity checks |
| `make test TEST_ARGS='tests/functional-parity/installed-executable.test.ts -t "owns native extension execution hooks outside the checkout"'` | PASS, exit 0: five genuinely packed/installed/outside-checkout print/JSON/RPC/regular/fullscreen cases; 402 unrelated cases unselected |
| `make test-e2e E2E_ARGS='e2e/extension-execution-live.spec.ts --retries=0'` | PASS, exit 0: one unchanged loaded-extension/continuation Chromium regression; not new browser metadata-rendering acceptance |
| Initial-candidate full `make test` and `make test-parity` | INTERRUPTED deliberately with SIGTERM after source review introduced the final details-bound enforcement. Both used the earlier candidate image; no individual-case results had been published. Neither campaign is green or a completed final-candidate gate; no hidden assertion failure or historical-cause diagnosis is claimed |

No complete final-candidate unit/parity/browser campaign is claimed. The focused installed pass is independent of the earlier §11 SIGSEGV and supports only its five named scenarios. No actual Pi plugin compatibility, full UI/session equivalence or blanket criterion closure follows.

## 13. Application-Impact Verification — Step 2: Context and Session State

### Approved scope and baseline

The user approved this bounded verification after §12: request-time context transformation without rewriting history, durable private extension state after resume, and restoration from the selected branch without borrowing excluded state. UI, package installation/reconciliation and broader session-control policy are outside this lot. Baseline `00dd8691` already commits §12; the working tree was clean at the start.

The user also requires a commit after each validated lot and no unrelated investigations. An incident is blocking only when reproduced under the same scenario, criteria and conditions; otherwise retain it as unconfirmed/non-reproduced, without converting an unexecuted boundary into a passing result. This does not retrospectively turn §11's failed command green.

### Existing coverage and precise missing evidence

- Core `sessions/session-active-entries.test.ts` already covers selected versus abandoned state, detached reads, compaction, related forks, independent clones, executable generations and store-backed restart across memory/disabled/durable/borrowed stores.
- CLI `extension-session-state-process.test.ts` already runs ten emitted RPC/print/JSON/regular/fullscreen memory/durable scenarios. Its fixtures perform actual process restarts; RPC checks selected ancestry and related copies, terminal hosts additionally check executable reload and failed-generation retention. Print/JSON prove state through physical tool/provider calls.
- Server `api/extension-execution-http.test.ts` already proves loaded request-context transformations, original user persistence, private-state omission from provider/browser DTOs and actual authenticated HTTP execution.
- SDK `sdk/execution-hooks.test.ts` already connects private state to a bounded continuation and checks resume/copy. Its resume previously reused the registry/store objects and did not run a newly selected fork through the provider.

Only that SDK scenario was strengthened; no product implementation, public API, new test framework or additional test case was introduced. The added evidence is a recreated registry/factory and newly opened store on resume, plus actual branch execution whose continuation depends on selected private state. Source owners inspected: `agent/provider-turn.ts` request copying/hook dispatch, `sessions/session-manager.ts` active-parent traversal and copy operations, and `sdk/agent-session.ts` idle branch/copy admission.

### Verified bounded effects

| Effect | Evidence |
|---|---|
| Request projection is not a journal rewrite | The synthetic physical provider receives `MODEL_ONLY:question`, then the transformed resumed inputs. Source/branch/resumed journals contain no `MODEL_ONLY:` marker |
| Private state drives execution | The first source turn reads no `review:state`, writes it and requests one continuation; the next turn reads it. Private `reviewed` data is not present in provider input |
| Excluded state does not leak into a related branch | Forking before the initial user entry starts without that later private state. Executing the fork independently reads absent/present state and makes its own two provider calls. Provider history excludes the source question; the source journal remains unchanged |
| Resume reconstructs state rather than relying on executable lifetime | Source, clone and branch handles are disposed and the original registry shut down. A recreated registry/factory and new `JsonlSessionStore` resume the source: the hook reads existing state and makes exactly one additional provider call, not another review continuation |
| Custom input remains distinct from private state | The resumed provider context includes the model-visible `custom_message` continuation; private `custom` state remains outside that context. The journal retains the original user text and native entry kinds |

### Executed Docker validation

Focused command (unchanged selectors before and after strengthening):

```bash
make test TEST_ARGS='packages/core/src/sdk/execution-hooks.test.ts packages/core/src/sessions/session-active-entries.test.ts packages/cli/src/cli/extension-session-state-process.test.ts packages/server/src/api/extension-execution-http.test.ts'
```

- Baseline: PASS, four files / 57 tests.
- First strengthened candidate: 56 PASS / one FAIL. The new expected provider-user array omitted the existing model-visible continuation (`[Custom Message: review:check]`). `sessions/session-context.ts` confirms that projection; the test expectation was corrected, not the product, its budgets or its behavior.
- Final strengthened candidate: PASS, four files / 57 tests. These are repeated executions of the same cases, not 114 distinct tests.
- `make typecheck`: PASS on the strengthened candidate and final corrected expectation; all workspace/parity checks.
- `make test TEST_ARGS='tests/functional-parity/installed-executable.test.ts -t "uses the actual installed PATH-bin for extension state|publishes installed active-branch state"'`: PASS, three cases / 404 unselected. Genuine outside-checkout installed declaration check and PATH-bin RPC/durable plus print/memory scenarios. This ran on the first strengthened image; the sole later code difference is the corrected SDK assertion above. Product, declarations and installed fixtures are identical; no new installed SDK branch scenario is claimed.

- `make lint-docs`: PASS, 111 Markdown files / 1,641 local links; `git diff --check`: PASS.

### Outcome and remaining boundary

This context/private-state verification lot is complete without a product correction or further arbitration. EXT-02 and PLG-10 remain PARTIAL, and the 56-criterion totals are unchanged. Native state mechanisms already deliver the bounded tested effects; different API names are not missing powers.

No upstream runtime, browser campaign, complete unit/parity campaign, new HTTP cold-restart/branch acceptance, arbitrary context/media transform or cross-process concurrency contract is qualified by this lot. Existing HTTP evidence is a separate regression control, not a substitute for those scenarios. UI and package lifecycle remain separate future lots.

## 14. Application-Impact Verification — Step 3: Native Declarative UI

### Scope, baseline and missing evidence

The user requested the same bounded verification/validation/commit workflow for the next lot. This lot examines existing native plugin interactions, not a new renderer or foreign plugin ABI. It starts from clean `9e9940b6`; only `e2e/interaction-live-boundary.spec.ts` and this report change. No product source, API, dependency, screenshot baseline or test framework is modified.

Existing coverage already provides:

- Core queue controls for concurrent requests, current-schema updates, bounded admission, per-request cancellation/deadlines, exactly-once settlement, stale-context withdrawal and interrupted accounting before terminal replay.
- Emitted RPC UI execution for presentation/replay, schema replacement, invalid-old response refusal, valid response, abort, session change and EOF.
- Actual HTTP controls for ordered snapshots/SSE, schema/identity/auth/origin refusal, Stop settlement, failed reload retention and successful generation withdrawal, including captured command callbacks.
- Web component controls for declarative fields, draft compatibility and inert presentation. The real browser journey already loads an extension from disk, renders its form, rejects an invalid value and resumes/cancels the command/provider.

The uncovered browser evidence was pending-form reconstruction after a page reload, exact field delivery to the loaded command, closure on Stop while the dialog is open, and refusal of a late response after settlement. The same browser test now covers those effects; no duplicate scenario framework or new test case is added.

### Strengthened real-host scenario

The existing disk extension holds a synthetic provider request and awaits a custom form from an actual HTTP-dispatched command. The journey now exercises three outcomes:

1. **Accept:** reload the page while the command is waiting, rediscover the same server-backed dialog, reject an invalid `mode`, then submit `mode: safe`, exact notes and `remember: true`. The command returns the exact accepted object, and the mock-provider run completes.
2. **Cancel:** reject an invalid response, cancel through the actual form, verify the exact cancellation result and normal provider completion.
3. **Stop:** reject an invalid response, issue the real HTTP Stop operation while the browser dialog is open, verify dialog removal, command cancellation, an empty queue and durable `stopped` state. No assistant response is rendered. This is not a test of clicking a browser Stop button through a modal.

Every outcome additionally checks an empty server queue, the expected terminal phase and a rejected late response (`404 EXTENSION_INTERACTION_NOT_FOUND`), with no reopened dialog. Script-shaped message text remains literal and creates no script node, including after page reload. Page reload is client reconstruction, not a server restart or executable reload.

Owning production paths inspected: Core `agent/{interaction-handle,runtime}.ts`, Server `api/agent-routes.ts`, Web `components/ExtensionInteractionDialog.tsx`. Existing generation tests separately verify withdrawal on a committed executable reload; the new browser assertions do not claim browser-level package unload/reload acceptance.

### Executed Docker validation

```bash
make test TEST_ARGS='packages/core/src/agent/runtime-interaction-queue.test.ts packages/core/src/agent/runtime-interaction-process.test.ts packages/cli/src/rpc/rpc-extension-ui-process.test.ts packages/server/src/api/interaction-queue-http.test.ts packages/server/src/api/queue-reconciliation-http.test.ts packages/web/src/components/extension-interaction-dialog.test.ts'
make test-e2e E2E_ARGS='e2e/interaction-live-boundary.spec.ts --retries=0'
make typecheck
```

- Six-file focused command: PASS before and after, 27 tests each; not 54 distinct cases. Final exit 0.
- Browser command: PASS before and after, one Chromium test each, zero retries. The final test contains accept/cancel/Stop, not three independently reported tests. Final exit 0.
- Final workspace/parity typecheck: PASS, exit 0. Test images build all four workspaces; the browser journey uses the real disposable Server and synthetic mock provider.
- `make lint-docs` and `git diff --check`: PASS. Criterion inventory remains 56 unique IDs: nine DONE, 29 PARTIAL, five ABSENT, 13 TO BE DEFINED.

No product defect was reproduced or speculative correction introduced. No new incident required a retry or an unrelated investigation. There is no complete unit/parity/browser campaign or independently installed RPC UI qualification in this lot.

### Remaining arbitration, not silently accepted gaps

Pinned Pi source still supplies TUI/RPC dialog-capable UI and `ExtensionUIContext.custom`/custom editors (`extensions/types.ts`); pinned Pi Web adapts component `render(width)` (`lib/rpc-manager.ts`). Both inspected clone revisions still match §1. This is source evidence, not executed upstream equivalence.

AiHarness's native forms/RPC intents deliver the bounded tested interactions, but ordinary terminal runs still do not supply `requestInteraction`, fullscreen panels remain text-only, and executable custom terminal/React/DOM components remain unsupported. Adding terminal dialogs, richer declarative presentation or executable components requires separate scope/security/UX arbitration; this verification does not approve or reject those implementations.

This bounded UI verification lot is complete. EXT-01, EXT-02 and PLG-10 remain PARTIAL; native renderer/host reach and broader package lifecycle are not closed by passing these tests.

## 15. Approved Native Terminal Dialogs — Confirmation and Selection

### Decision and implementation boundary

After §14, the user explicitly approved native declarative interactions in ordinary/fullscreen terminals, starting with confirmation and selection. This lot starts from clean `ba0725be`; it does not authorize arbitrary terminal components, Pi code compatibility, input/editor/custom forms, or interactive print/JSON. EXT-01, EXT-02 and PLG-10 remain PARTIAL.

The missing behavior was concrete: the terminal command/tool contexts did not supply `requestInteraction`. Existing RPC/Core/Web interaction scenarios cannot establish physical terminal input ownership. Two new genuine PTY cases were first run before wiring the adapter: both failed with `MISSING_TERMINAL_INTERACTION`. Their later assertions additionally cover direct/model tools, paste and shutdown; the initial red result is only evidence of the original missing callback.

CLI `tui/terminal-interactions.ts` now owns a small process-local confirm/select adapter. `index.ts` supplies it only on real stdin/stdout TTYs, binds command and tool lifetimes, suspends/restores editor draft/caret/undo, gates input before normal dispatch, and renders through regular text output or the existing fullscreen host view. `commands/handler.ts` forwards the optional callback with a captured command signal. Core APIs/journal/Server/Web are unchanged; no foreign renderer, event alias, package dependency or framework is added.

### Delivered behavior and focused evidence

| Behavior | Evidence |
|---|---|
| Confirmation and selection | Arrows/Enter choose; confirmation starts at No and accepts y/n. Exact option values are returned even when labels duplicate. New adapter unit controls and genuine regular/fullscreen PTYs |
| Command, direct tool and model tool reach | The same synthetic loaded extension is invoked through `/ask`, `/tool` and a physical mock-provider tool request; accepted values reach its actual handlers |
| Cancellation versus interruption | Escape cancels only the head dialog; Ctrl+C cancels pending dialogs and interrupts the active operation; Ctrl+D exits while a command is awaiting its dialog, with cancellation settled before process exit |
| Input ownership | A draft typed before a model-tool dialog reappears after completion. Framed paste containing an answer and `/quit` cannot answer, dispatch, exit or enter the draft while the dialog is open |
| Updates, deadlines and withdrawal | Unit controls cover FIFO queue, schema replacement, original deadline, caller/owner abort, explicit close, closed adapter and stale bound generations. PTYs separately execute update, timeout and close. Committed CLI reload withdraws the adapter generation; failed candidates do not call withdrawal |
| Bounded inert presentation | 16 pending dialogs, 100 options, 16,384 UTF-8 bytes per string, 128,000 bytes per dialog, 512,000 aggregate. Labels/title/message are redacted and control-filtered for display. Unsupported request kinds immediately cancel |
| Preserved headless/RPC boundary | Existing print/JSON/RPC/regular/fullscreen execution scenarios and emitted RPC UI controls pass; print/JSON never receive the terminal callback. Non-TTY interactive input also does not acquire it |

The adapter owns dialog response semantics only. Cancellation is not rollback of privileged Node effects; successful executable replacement is not a general sandbox/unload transaction. The ordinary terminal prints successive inert dialog frames rather than erasing scrollback. Tests use synthetic extensions/providers and Linux xterm PTYs, not live services or arbitrary OS/emulator certification.

### Executed validation

```bash
make test TEST_ARGS='packages/cli/src/tui/terminal-interactions.test.ts packages/cli/src/cli/terminal-interactions-process.test.ts packages/cli/src/cli/extension-execution-process.test.ts packages/cli/src/rpc/rpc-extension-ui-process.test.ts packages/cli/src/tui/fullscreen-input.test.ts packages/cli/src/commands/handler.test.ts'
make test TEST_ARGS='tests/functional-parity/installed-executable.test.ts -t "owns native terminal confirmation and selection outside"'
make typecheck
```

- Final focused command: PASS, six files / 115 tests. Four new adapter cases and two new PTY cases extend existing owners rather than duplicate the RPC/browser suites.
- Final installed command: PASS, two genuinely packed/PATH-bin/outside-checkout regular/fullscreen PTYs, 407 unrelated cases unselected. It reuses the same terminal fixture, including command/direct/model-tool execution, suspended draft, ignored paste and pending-dialog shutdown.
- Final workspace/parity typecheck: PASS, exit 0; test images build all four workspaces.
- `make test TEST_ARGS='packages/cli/src/cli/keybindings-process.test.ts packages/cli/src/cli/keybindings-escape-process.test.ts'`: PASS, two files / 25 unchanged owning keyboard/editor/escape controls, exit 0.
- `make test-parity`: FAIL, three files / 35 PASS, installed suite fails its initial `npm run build --prefix packages/core` prerequisite with compiler `code=null, signal=SIGTRAP`; 409 installed cases publish no result. This is a failed campaign, not a tool/dialog assertion failure.
- Exact same `make test-parity` command, unchanged candidate: the failing Core build prerequisite completes and outside-checkout consumer execution proceeds (observed `cache-control.ts` and Responses continuation consumers). The SIGTRAP is not reproduced at that criterion. The wider 409-case campaign is then deliberately interrupted with SIGTERM to avoid expanding this lot into unrelated provider qualification; Make exits 2. It is INTERRUPTED, never a complete passing parity gate. The final two-case installed command independently passes the same package-build prerequisite and both owning dialog scenarios. No toolchain cause/fix or retrospective pass is claimed; under the user's same-criteria rule the unreproduced compiler incident does not block this bounded lot.
- `make lint-docs`: PASS, 111 Markdown files / 1,642 local links; `git diff --check`: PASS. No full unit/browser/installed campaign is claimed. Browser/Core/Server code is unchanged.

### Remaining work

Text input/editor dialogs are deliberately later lots. Executable custom TUI/React/DOM rendering remains outside the approved direction. This bounded increment does not close the parent plugin/UI criteria or certify all package/reload/browser lifecycles.

## 16. Approved Native Terminal Dialogs — Text Input and Multiline Editing

### Scope and missing coverage

The user requested continuation after §15, under the previously approved native declarative direction. Baseline `4e65c830` is clean. Existing controls cover confirm/select, lifecycle, draft isolation and real PTY/installed hosts; they do not establish editable text, multiline values, inert text paste or preservation of an edited draft across schema updates.

The same `TerminalInteractions` adapter now accepts `input` and `editor`, reusing the existing `EditorState` instead of another text engine. `index.ts` forwards decoded text and bounded framed paste to the active dialog; it still intercepts dialog input before conversation dispatch. Existing CLI/installed fixtures are extended, not replaced with another harness. No Core/public type/journal/Server/Web/package/dependency change is made.

### Delivered bounded contract

- **Input:** initially empty, optional placeholder, Enter accepts a string (including empty). Pasted newlines/tabs become spaces. They do not execute a slash command or submit automatically.
- **Editor:** optional `output` prefill; Enter inserts a newline and Ctrl+S accepts. Pasted line breaks are retained as text. Rendering shows up to three bounded lines around the caret.
- Both use isolated grapheme/word/caret/deletion/undo state. Text drafts are capped at 16,384 UTF-8 bytes each, separately from existing queue metadata limits; oversized additions are rejected atomically with fixed feedback. Existing per-stack 100-snapshot/1-MiB undo/redo bounds are retained. Displayed/returned values are credential-redacted; these are not password fields.
- Same-kind updates preserve the edited draft and undo history, ignoring replacement prefill. Changing kind starts fresh. Original deadline, caller/owner abort, explicit close, operation/reload retirement and terminal shutdown remain attached to the original admitted handle.
- Confirm/select retain their prior key behavior and ignore paste. Escape cancels the head, Ctrl+C interrupts, Ctrl+D exits; conversation draft/caret/undo remain separate. Print/JSON/non-TTY still do not acquire the callback; RPC retains its independent adapter. Custom forms and executable renderers remain unsupported.

### Evidence and Docker validation

Two new adapter cases cover Unicode grapheme deletion, multiline prefill, caret movement, redaction, same-kind draft/undo retention, kind-change reset and atomic oversized-edit refusal. Before implementation, the owning command `make test TEST_ARGS='packages/cli/src/tui/terminal-interactions.test.ts'` reports two FAIL/four PASS: the new insertion capability is absent. After implementation the six cases pass.

The same two genuine PTY cases now additionally execute command input/editor values, multiline/flat paste containing `/quit` without dispatch, a pending-input timeout, input Escape, editor Ctrl+C, pending-input Ctrl+D and model-requested editor output. A model-tool dialog retains a separately typed conversation draft across completion. Direct-tool confirmation and prior select/update/close controls remain regression cases. Installed tests retain their existing confirm/select names/selectors but rerun this expanded fixture through the actual installed PATH-bin, not the checkout.

Final commands:

```bash
make test TEST_ARGS='packages/cli/src/tui/terminal-interactions.test.ts packages/cli/src/cli/terminal-interactions-process.test.ts packages/cli/src/cli/extension-execution-process.test.ts packages/cli/src/rpc/rpc-extension-ui-process.test.ts packages/cli/src/tui/fullscreen-input.test.ts packages/cli/src/commands/handler.test.ts packages/cli/src/cli/keybindings-process.test.ts packages/cli/src/cli/keybindings-escape-process.test.ts tests/functional-parity/functional-parity.test.ts'
make test TEST_ARGS='tests/functional-parity/installed-executable.test.ts -t "owns native terminal confirmation and selection outside"'
make typecheck
```

- Final focused/contract command: PASS, nine files / 169 cases, exit 0. Includes the same two expanded PTY cases, six adapter cases, 27 public CLI/JSON/RPC/SDK contract cases and unchanged owning regressions.
- Final genuine installed subset: PASS, two regular/fullscreen cases, 407 unrelated cases unselected, exit 0.
- Final workspace/parity typecheck: PASS, exit 0. Images build all four workspaces. Earlier smaller green candidates are not additional distinct cases; a final caret-boundary review and its unit assertions are included in these final results.
- `make lint-docs`: PASS, 111 Markdown files / 1,642 local links; `git diff --check`: PASS. The 56-criterion inventory/status totals remain unchanged.

No complete global parity/browser/unit campaign is claimed or needed as evidence for a different boundary. §15's failed/interrupted campaigns remain retained, not relabelled or retried here; no new native failure required a same-criteria reproduction or unrelated investigation.

### Outcome

This input/editor increment is complete and ready for its own commit. EXT-01, EXT-02 and PLG-10 remain PARTIAL: native text dialogs do not establish arbitrary renderer, custom-form or full plugin/package lifecycle equivalence.

## 17. PLG-01 / PLG-03 — Saved Native Package to Real CLI Execution

### Scope and uncovered behavior

The user requests continuation by bounded committed lots and now explicitly requests the treated audit IDs and global status at each progress update. This lot verifies PLG-01/PLG-03's native declaration-to-load path, starting from clean `e6fbd8ba`; it does not approve automatic network installation, foreign package syntax, executable lifecycle scripts or a settings-store migration.

Existing Core package/manifest controls already cover resource selection, empty arrays, filters, trust, passive metadata and bounded modules. Existing CLI TypeScript package cases seeded `plugins.json` through Core directly and proved one factory/hook plus tool declaration, not physical tool execution. Other existing owners cover Markdown and theme sources separately. The precise missing evidence here is real CLI installation of a local native package, cold consumption of its saved declaration, a model-requested tool/result roundtrip, and empty extension filtering at the next startup.

### Strengthened existing owners

- `cli/typescript-extensions-process.test.ts`: its six existing package cases (print/JSON/RPC, ordinary/contributed-option startup) now install through the actual emitted `package install` CLI. The manifest uses a custom `src/*` declaration and exclusion, while empty skills/prompts/themes arrays suppress conventional decoys. A declaration file and excluded/undeclared executable decoys must never execute. Installation produces no import/factory trace.
- Each cold startup imports/evaluates the selected TypeScript factory exactly once, including early contributed-option admission. Its synthetic provider requests the contributed tool; the tool executes once and returns `7`, which the next physical provider call must receive. Two request hooks/physical calls replace the former single declaration-only turn. `plugins.json` bytes remain unchanged by startup.
- The same cases call the real CLI `package configure --extensions=`. Administration does not reimport the factory; the next cold startup uses the ordinary mock provider with no further package import/hook/tool trace. This proves saved empty filtering, not automatic unloading from an already running process.
- `cli/fixtures/extension-execution-probe.mjs` gains a local-package test variant, preserving its default explicit-module scenarios. The new installed-executable case runs `package install` and a fresh print invocation through the genuine installed PATH-bin, without `-e` or `--no-extensions`. The existing provider/tool/context/continuation/result assertions then prove actual loaded effects and 13 once-counted persisted tokens, with private state excluded from model-visible input. No new scenario framework is introduced.

Only those three test owners and this report change. No production bug or missing power was demonstrated on this bounded explicit native path; no product correction is made.

### Executed Docker validation

```bash
make test TEST_ARGS='packages/core/src/plugins/plugin-service.test.ts packages/core/src/extensions/module-manifest.test.ts packages/cli/src/cli/typescript-extensions-process.test.ts'
make test TEST_ARGS='packages/core/src/plugins/plugin-service.test.ts packages/core/src/extensions/module-manifest.test.ts packages/cli/src/cli/typescript-extensions-process.test.ts packages/cli/src/cli/extension-execution-process.test.ts'
make test TEST_ARGS='tests/functional-parity/installed-executable.test.ts -t "loads a saved native package and executes its tool"'
make typecheck
```

- Original three-file baseline: PASS, 95 cases. Strengthened three-file command: PASS, the same 95 cases (six existing package scenarios strengthened, not six extra cases).
- Final four-file command: PASS, 100 cases, exit 0, including the unchanged five-mode explicit-module fixture paths after adding its package variant.
- Final workspace/parity typecheck: PASS, exit 0. Images build Core/CLI/Server/Web; tests use synthetic code/providers and local sources, never real registries/accounts.
- First installed command: FAIL with `Segmentation fault (core dumped)`, Make Error 139 / exit 2 after Vitest RUN, before any individual result. No compiler/product/test cause is established.
- Exact same installed command on the same frozen candidate: PASS, exit 0, one actual packed/installed/PATH-bin/outside-checkout case; 409 unrelated cases unselected. The SIGSEGV is not reproduced under the same selector/conditions and is non-blocking under the user's rule. The initial failure remains failed, not retroactively repaired or called green. No retries or budget/assertion changes are embedded in the test.
- `make lint-docs`: PASS, 111 Markdown files / 1,642 local links; `git diff --check`: PASS; criterion inventory/status assertion: unchanged 56 unique IDs.

### Outcome, progress and remaining work

**Bounded lot: validated. PLG-01: PARTIAL. PLG-03: PARTIAL. Audit: IN PROGRESS, 9/56 closed (16.1%), 47 open — 29 PARTIAL / five ABSENT / 13 TO BE DEFINED.**

This receipt establishes the explicit saved global/local-source native CLI path and one independently installed print boundary, not whole-package parity. Project/global identity precedence, all resource kinds/hosts, Server/browser execution/reload, missing declarations/diagnostics, npm/Git source installation and temporary-package cleanup remain separately scoped. In particular, `settings.packages` automatic startup installation/network policy is not supplied by testing `plugins.json`; it still requires its own contract/arbitration before implementation. No complete unit/parity/browser campaign or global incident repair is claimed.

## 18. PLG-01 / PLG-03 — Native Package HTTP Execution and Server Service Restart

### Scope, baseline and missing evidence

Baseline `99ff1620` is clean. This lot continues PLG-01/PLG-03 at the Server/API boundary and adds bounded PLG-07 evidence for catalogue versus live executable state. The user still requires a commit per validated lot, same-criteria reproduction of incidents, and treated IDs/global counts at every progress update.

Existing `web-server.test.ts` already installs a trusted project package, checks skills, persisted-session reload, disable/trust refusal/removal, but its executable entry was empty. Existing emitted TypeScript tests exercise direct/directory-manifest tools, dependency reload, failed-candidate retention and workspace retirement, not a saved package record or service restart. The missing evidence is actual package tool execution after HTTP installation/admission, passive inventory before reload, withdrawal only after reload, and reconstruction from saved package/trust stores in fresh Server services.

Only `packages/server/src/web-server.test.ts`, `packages/server/src/api/typescript-extensions-process.test.ts` and this report change. No production implementation, public contract, dependency or test framework is added.

### Strengthened actual-host evidence

| Behavior | Concrete evidence |
|---|---|
| Administration remains passive | The existing combined Server scenario now installs a synthetic package whose module records import/factory/tool effects. Install, refreshed catalogue GET, skills GET and local-source update check leave that trace empty; refreshed catalogue GET preserves `plugins.json` bytes |
| Explicit reload admits real executable effects | HTTP reload for a session created before admission imports the module/runs the factory. Real HTTP run admission dispatches its model-requested tool; the synthetic provider receives `PACKAGE_HTTP_TOOL_RESULT`, the run completes, and canonical session state contains that result |
| Catalogue flag is not live code | After HTTP disable, skills disappear from the catalogue but the previously admitted tool still executes. A successful explicit reload removes it; a new run retains the same session allow-list naming the tool, yet its physical tool list excludes it, no tool message appears and the effect trace stays unchanged. Thus refusal is not masked by changing the allow-list. This closes only this PLG-07 sequence, not all lifecycle/in-flight cases |
| Saved project packages are consumed by emitted Server services | A third package variant reuses the existing disposable Node fixture and real compiled Server/Core. HTTP installs a local declared TypeScript package in each of two independently trusted workspaces; metadata reads do not import it. Reload exposes a real tool/result roundtrip |
| Service restart restores declarations | After a completed run, stop/start constructs new Server services and a new listener over the same data/trust stores. Before another reload, the package tool is already registered and executes again; TypeScript import effects show a fresh evaluation and `plugins.json` bytes remain unchanged. This is a service/runtime restart inside the same Node child, not a new OS process |
| Existing refusal/rollback boundaries remain | The emitted package variant also reuses dependency replacement, same-workspace syntax-failure retention and failed-next-workspace retirement. Existing direct/manifest cases remain. The combined scenario retains relative-path rejection, trust-gated install/enable, persisted-session ownership checks and removal |

All execution is synthetic/loopback. No personal credentials, registry/cloud request, browser journey or package-manager lifecycle permission is introduced.

### Reproduced fixture failure and bounded correction

The existing combined package scenario passes before strengthening and in isolation afterward. The first five-file qualification then reports 74 PASS / three FAIL: the package case times out at its unchanged 5,000-ms budget, followed by subagent/trust-state failures. An exact unchanged reprise reproduces the same three failures; they are not dismissed under the non-reproduction rule.

Source inspection identifies the preceding combined test's intentional persisted project tool allow-list. It excludes the newly contributed tool. The added run checks had assumed declaration alone implied admission; that is a fixture error, not permission to weaken native selection. The fixture now explicitly admits only its tool in its own sessions through the existing configuration HTTP API, leaving the project policy unchanged. Synthetic runs use zero agent retries and report any terminal failed/stopped phase immediately rather than hiding it behind a completion-only wait. The enclosing timeout remains 5,000 ms; no assertion or product guard is relaxed.

The full corrected group passes all 77 cases, including both previously failing following cases. This qualifies the corrected fixture; it does not retrospectively pass either failed campaign or diagnose unrelated historical incidents.

### Executed Docker validation

```bash
make test TEST_ARGS='packages/server/src/web-server.test.ts -t "manages trusted project plugins explicitly and atomically reloads package skills"'
make test TEST_ARGS='packages/server/src/web-server.test.ts packages/server/src/api/extension-execution-http.test.ts packages/server/src/api/typescript-extensions-process.test.ts packages/server/src/api/npm-settings-http.test.ts packages/server/src/runtime/configured-plugin-service.test.ts'
make typecheck
```

- Isolated existing owner: PASS before and after initial strengthening, one case / 42 unselected each. Not two distinct cases.
- Five-file initial candidate and identical reproduction: each 74 PASS / three FAIL, exit 2. No suppressed failure or speculative product fix.
- Corrected and final-reviewed five-file groups: PASS, 77 cases each, exit 0: combined Server43, extension HTTP1, emitted TypeScript3, npm HTTP27, configured service3. Final review preserves the same session allow-list through withdrawal, strengthening the negative control rather than masking it; repeated passes are not additional distinct cases. One new package variant extends the existing emitted fixture; the combined scenario is strengthened in place.
- Final workspace/parity typecheck: PASS, exit 0; test images build all four workspaces.
- `make lint-docs`: PASS, 111 Markdown files / 1,642 local links; `git diff --check`: PASS; criterion inventory/status assertion: unchanged 56 unique IDs.

### Outcome and audit progress

**Bounded lot: validated. PLG-01 / PLG-03 / PLG-07: PARTIAL. Audit: IN PROGRESS — 9/56 closed (16.1%), 47 open (29 PARTIAL, five ABSENT, 13 TO BE DEFINED).**

The delivered subset now has separate CLI/installed (§17) and real HTTP/emitted-Server evidence (§18). It is not browser acceptance, a fresh-OS-process Server restart, installed Server distribution, all resource kinds/sources/scopes, project/global precedence, automatic missing-package installation, temporary packages or complete executable lifecycle qualification. Those remain explicit future scopes/arbitrations; no whole criterion or full unit/parity/browser campaign is claimed closed.

## 19. PLG-01 / PLG-03 — Real Browser Settings to Package Effects

### Scope and coverage gap

Baseline `b4da11ac` is clean. This lot continues PLG-01/PLG-03 through the real browser and adds bounded PLG-07 disable/reload evidence. Existing Settings package journeys intercept APIs; the real `extension-execution-live.spec.ts` previously loaded a standalone extension from its conventional directory and admitted a run through a test HTTP request. Neither connected actual Settings actions, saved package declarations and composer-driven effects in one real browser journey.

Only that existing browser scenario and this report change. The same native hook/continuation fixture now lives in a local synthetic package with a custom `code/*.mjs` declaration and empty skills/prompts/themes arrays. The fixture records module/factory effects and supplies an inert text widget. No product implementation, dependency, live account/registry, executable client UI, screenshot baseline or test framework is introduced; no extra browser case is added to replace the existing one.

### Qualified real-browser sequence

1. Trust the project through its real confirmation dialog. Open Settings through its actual navigation, enter the absolute local package source, choose project scope and click Install. The real response inventories one extension; module/factory effects remain empty. Installation/catalogue presentation does not execute it.
2. Click Settings' Reload resources. The real backend reports no errors/no restart required, and exactly one import/factory effect appears. Close Settings, click New chat and send the original proof text through the actual composer; the observed run request selects the synthetic mock provider.
3. The accepted assistant response is transformed, one bounded custom continuation yields a second assistant message, and the widget is actually expanded/visible. Script-shaped answer/widget text creates no script node or window execution marker.
4. Disable the package through its real Settings checkbox. Send the same text again in the same conversation: the loaded hooks/widget remain effective until explicit reload. This checks catalogue state versus live executable state, not an assumed immediate unload.
5. Click Reload resources again. The third composer submission now produces one ordinary mock answer, no extra continuation and no widget. Module/factory effects remain unchanged after retirement. All three starts retain the same session identity; canonical state contains three user and five assistant messages (two + two + one).
6. Fully reload the page. The original accepted extension answer remains in history, the last ordinary mock answer remains, and the widget is absent. Retirement does not rewrite prior accepted history. Script-shaped historical content remains inert. Cleanup removes the disposable package record via API, reloads and removes its source files; cleanup is not claimed as a tested browser Remove action.

The existing intercepted Settings package journey is retained as a separate regression control. CLI/installed (§17), API/emitted Server (§18) and real browser (§19) evidence remain separately scoped, not interchangeable certificates.

### Failed candidates and focused fixture corrections

- Original direct-extension browser selector: PASS, one Chromium case, zero retries.
- First expanded package candidate: FAIL, one case. Re-running the exact same command/code reproduces the failure at the same state read. Browser failure artifacts show `Trop de requêtes`; the Server rate limiter maps that response to HTTP 429. Excess full-document navigations exhausted protected reads, and the test then accessed `run.phase` without checking HTTP status. Neither failed run is reclassified as passing.
- The fixture switches to actual in-app Settings navigation and composer submissions in one conversation, retaining one final full-page reload. State reads assert HTTP 200 before decoding. No production quota, timeout, assertion strength or in-case HTTP 429 retry is changed; the existing read-budget fixture only reserves quota between cases.
- The first SPA candidate reports one real-journey FAIL/one mocked-Settings PASS: it looked for Send while the real welcome screen still required New chat. The fixture adds that actual user action, rather than bypassing application state. Final review additionally checks the widget body is expanded/visible, not merely text present inside collapsed details.

### Executed Docker validation

```bash
make test-e2e E2E_ARGS='e2e/extension-execution-live.spec.ts --retries=0'
make test-e2e E2E_ARGS='e2e/extension-execution-live.spec.ts e2e/settings.spec.ts -g "native package Settings|gère les plugins npm/git/path" --retries=0'
make typecheck
```

The first selector supplies the original pass and the two identical failed expanded-candidate runs above. The second selector supplies the failed SPA candidate and final corrected qualification: **two Chromium cases PASS, zero retries, exit 0** (one real package/composer journey, one unchanged intercepted Settings regression). Repeated commands are not additional distinct cases. Final workspace/parity typecheck passes, exit 0; Docker builds all four workspaces and the genuine browser assets. `make lint-docs` passes (111 Markdown files/1,642 local links), `git diff --check` passes, and the criterion inventory remains 56 unique IDs.

### Outcome and audit progress

**Bounded lot: validated. PLG-01 / PLG-03 / PLG-07: PARTIAL. Audit: IN PROGRESS — 9/56 closed (16.1%), 47 open (29 PARTIAL, five ABSENT, 13 TO BE DEFINED).**

This is one English desktop Chromium project/local-package path, not full locale/device coverage, every resource kind/source/scope, update/rollback/in-flight lifecycle, project/global precedence, automatic missing-package installation or temporary packages. No whole criterion, complete unit/parity/browser campaign, general security claim or historical incident repair follows from this receipt.

## 20. PLG-01 — Native Resource Declaration/Discovery Closure

### Scope and missing evidence

Starting from clean `a1a32512`, the user requests continuation until the treated criteria are closed, still one validated commit per bounded lot. §§17–19 proved package extension execution across CLI/API/Web but did not by themselves close PLG-01's other resource kinds. Existing Core inventory/manifest, CLI Markdown discovery/scoped-selector and theme-source scenarios already cover much of that contract. The remaining targeted gap was a real browser package with all four kinds in custom directories, actual skill/prompt consumption and excluded decoys, plus package terminal palettes selected by custom-directory patterns/exclusions. Two existing scenarios are strengthened; no product/API/policy change or new framework is introduced.

### Requirement-to-evidence closure map

| PLG-01 requirement | Concrete evidence and boundary |
|---|---|
| Native manifests/conventions and all four kinds | Core `plugins/plugin-service.test.ts` inventories extensions/skills/prompts/themes and verifies passive scans. The real browser fixture now declares `code`, `content/skills`, `content/prompts` and `palettes`; actual Settings installation returns exactly one of each kind and the expanded resource inventory displays all four custom paths |
| Patterns and exclusions | The browser fixture places a throwing executable, excluded skill/prompt and malformed palette beside admitted files. Each kind has a positive glob and explicit negative pattern. They never appear in inventory; reload succeeds and the admitted hook/widget run. CLI global/project package palettes now use `palettes/*.json` and `!palettes/skip.json`, with an invalid excluded palette; genuine regular/fullscreen PTYs select the admitted palette identity/provenance |
| Empty arrays and narrowing stay empty | Core namespace/manifest selection and saved filter tests; §17's actual CLI saved-empty-filter control retains no tool/factory. Core's common resource selector supplies the same native field semantics to CLI and Server/Web; this is not a new empty-array lifecycle policy |
| Extensions are actually executable | §§17–19 provide actual CLI/installed, HTTP/emitted Server and browser effects, separately. Fresh browser qualification still imports/runs the admitted factory, transforms provider output, supplies one continuation and presents an inert widget; disabling alone retains live effects, explicit reload withdraws them |
| Skills/prompts reach native consumers | Fresh CLI Markdown process suites load/read the declared global/project package resources through real host discovery, preserve suppression/trust/explicit-source semantics and exercise reload. In the real browser, Settings explicitly reads `BROWSER_PACKAGE_SKILL_BODY` without importing the extension; the actual slash palette selects `/browser-package-prompt`, expands its bytes into the composer, and a real composer submission sends exactly those bytes to the mock provider run |
| Themes reach their native consumer | Fresh CLI theme process suite loads selected package palette bytes and reports the selected identity in regular/fullscreen PTYs. Web exposes that native palette in its real resource inventory; terminal palettes are not CSS plugins and no unsupported Web theme application is claimed |
| Metadata does not execute code | Browser installation/inventory and explicit Markdown instruction reading keep the import/factory trace empty. Only explicit executable reload changes it to `import`, `factory`; Core passive-inventory and manifest scan controls pass separately |

### Executed Docker validation

```bash
make test TEST_ARGS='packages/core/src/plugins/plugin-service.test.ts packages/core/src/extensions/module-manifest.test.ts packages/cli/src/cli/resource-scoped-selectors-process.test.ts packages/cli/src/cli/resource-discovery-process.test.ts packages/cli/src/cli/theme-sources-process.test.ts'
make test-e2e E2E_ARGS='e2e/extension-execution-live.spec.ts --retries=0'
make typecheck
```

All commands pass, exit 0: **five files/166 tests**, **one real Chromium case, zero retries**, workspace/parity types. Logs: `/tmp/pi-plg01-resources.log`, `/tmp/pi-plg01-browser.log`, `/tmp/pi-plg01-types.log`. No failed/interrupted application test campaign occurred in this lot; earlier incidents remain recorded in their original sections. Docs lint passes (111 Markdown files/1,642 links), as do diff and criterion inventory checks. The first Docker inventory check failed with `EISDIR` reading a bind-mounted report, reproduced unchanged (`/tmp/pi-plg01-inventory-mount-reproduction.log`); feeding the same report/check through stdin instead passes with 56 unique IDs and the counts above. This is a check-transport correction, not a repaired product defect or a passing bind-mount attempt.

### Outcome

**PLG-01: DONE for native resource declaration/discovery. PLG-03 and PLG-07: PARTIAL. Audit: IN PROGRESS — 10/56 closed (17.9%), 46 open (28 PARTIAL, five ABSENT, 13 TO BE DEFINED).**

Closure relies on the complete evidence map, not merely the latest browser pass. It does not establish Pi import/manifest compatibility, arbitrary Web/terminal components, package-source/identity precedence, automatic network installation, temporary packages or complete update/remove/in-flight lifecycle. Those belong to their separate criteria. No general runtime-parity or security certificate is implied.

## 21. PLG-07 — Managed npm Update/Remove and In-Flight HTTP Authority

### Scope and coverage gap

Baseline `f0e8742d` is clean. Existing HTTP npm settings scenarios prove transport admission and managed version updates, but their packages have no executable resources. Existing generation HTTP/process scenarios exercise direct managed modules, not a real installed npm package being updated/removed. The existing disposable npm executable fixture gains an optional synthetic module body; one focused scenario connects its genuine Core installer/state/files to public Server actions and executable generations. No external registry, real account, product edit, new test framework or installation-policy change is involved.

### Executed behavior

- A session and fixed session tool allow-list exist before package installation/admission. HTTP installation publishes the saved package but its command remains 404 until explicit reload.
- A real provider/tool turn executes version 1 and waits on a native confirm. The provider is deliberately held after its tool result so later revocation is checked while the run remains active, not after completion.
- Actual npm updates publish versions 2/3 with respectively invalid syntax and a rejecting factory. Before reload the command is still version 1. Each rejected executable candidate retains the request snapshot, previous command/source owner and interaction authority; an additional callback request is accepted and resolved through HTTP. No interaction-clear call occurs.
- A valid version 4 update still does not change the live command by itself. Successful explicit reload commits version 4, clears once, cancels the pending version 1 tool exactly once and immediately refuses its old callback while the original run is active. A late HTTP response is 404; the journal has one cancellation and the persisted tool result reports version 1/cancelled.
- A new real tool turn executes version 4 in the same original session. HTTP removal deletes the actual owned installation tree and catalogue record, but a new command invocation still returns version 4 and the tool continuation remains pending. Unmanaged fixture bytes remain unchanged. Explicit reload then withdraws the command/tool, clears once more, cancels version 4 once and rejects stale authority/HTTP responses.
- A further composer-independent HTTP model run in that same session and unchanged allow-list physically receives no package tool and creates no additional tool result. Builtin/runtime behavior is not replaced by a catalogue-only assertion. Staging/backup/lock residue controls pass.

### Failed evidence and correction

1. `/tmp/pi-plg07-managed-target.log`: one FAIL/27 unselected, fixture expected session creation 200 but the actual public contract returns 201. Corrected to strict 201; no API change.
2. `/tmp/pi-plg07-managed-target-v2.log`: one FAIL/27 unselected on `Object.is` of tool execute functions after factory rejection. The identical selector/candidate reproduces in `/tmp/pi-plg07-managed-target-v2-reproduction.log` (one FAIL/27 unselected). Core `ExtensionRegistry.replaceManaged` explicitly restores previous factories by re-execution, so object identity is not the native retention contract. The corrected test instead proves previous command output/source owner, preserved pending work, authorized additional callbacks and no epoch clear. It does not claim preserved ephemeral factory closures.
3. `/tmp/pi-plg07-managed-target-v3.log`: one FAIL/27 unselected because the test incorrectly expected the shared `plugins` parent to be empty; the owned tree was removed but its `installed` parent remains. The corrected assertion checks the actual installed path for ENOENT and separately preserves unmanaged source bytes. No production cleanup change is made.

These attempts are retained as failures, not passing campaigns or repaired product defects. No timeout, network admission, quota or functional acceptance requirement was relaxed.

### Final Docker validation and outcome

```bash
make test TEST_ARGS='packages/server/src/api/npm-settings-http.test.ts packages/server/src/api/queue-generation-http.test.ts packages/server/src/api/queue-generation-process.test.ts packages/server/src/api/typescript-extensions-process.test.ts packages/core/src/plugins/plugin-service.test.ts'
make typecheck
```

Final **five files/53 tests PASS**, exit 0 (`/tmp/pi-plg07-managed-final.log`), including the existing public-Core child process and emitted Server package restart controls. Workspace/parity typecheck PASS, exit 0 (`/tmp/pi-plg07-managed-types-final.log`). Docs/diff checks pass separately. No complete browser/installed/parity campaign is claimed.

**Bounded HTTP lot validated. PLG-07: PARTIAL; PLG-03: PARTIAL; PLG-01: DONE. Audit: IN PROGRESS — 10/56 closed (17.9%), 46 open (28 PARTIAL, five ABSENT, 13 TO BE DEFINED).**

CLI/RPC and actual browser update/remove boundaries are still separate work. Startup installation/network policy and temporary packages still require explicit arbitration for PLG-03; this passing managed lifecycle does not close them.

## 22. PLG-07 — Real CLI Package Replacement/Removal and RPC Restart

### Scope and evidence

Starting from clean `f0245791`, three focused variants extend the existing TypeScript CLI process owner. They use its real `package install` fixture, one independent explicitly loaded synthetic mock-provider driver and the actual emitted CLI. That driver remains outside the package under test, asserts that builtin `read` survives, dispatches genuine `typed_docs` tool calls when physically offered, and records delivered results. No executor, tool allow-list or source admission is swapped to fake withdrawal.

- **Regular/fullscreen PTYs:** admitted tool bytes return 7. Updating the local package's TypeScript entry/dependency on disk still returns 7 until `/reload`; successful reload returns 8 and the hook reads the new dependency. A syntax-invalid candidate fails and still returns 8; a repaired candidate reads a third dependency value. Real standalone CLI `package remove` unregisters the saved package without changing its source bytes. The running terminal still returns 8 until explicit reload, then physically offers no package tool and returns `absent` while builtin tools remain.
- **RPC:** the running process likewise retains 7 after disk edits, then is genuinely terminated and restarted to read 8. Actual CLI removal preserves source bytes and leaves the still-running RPC process at 8; a second real process restart withdraws the package tool. Every process opens the same durable session ID/store; the independent provider asserts that the original assistant answer remains in its actual request history. This is OS-process restart evidence, not merely service restart or a claim of executable RPC hot reload.
- Terminal cases finish with six genuine tool executions then one absent-tool run; RPC has four then one. Unique request/response markers correlate footer readiness with each real result. Distinct whole-registry counts prevent old fullscreen transcript acknowledgements from satisfying a new reload. Final source hook sequences distinguish original, second and repaired third dependency bytes; durable history contains the final absent-tool answer.

### Validation and retained failures

```bash
make test TEST_ARGS='packages/cli/src/cli/typescript-extensions-process.test.ts -t "package lifecycle"'
make test TEST_ARGS='packages/cli/src/cli/typescript-extensions-process.test.ts packages/cli/src/cli/package-command.test.ts packages/cli/src/extensions/extension-loader.test.ts'
make typecheck
```

First targeted attempt (`/tmp/pi-plg07-cli-target.log`): **RPC1 PASS, PTY2 FAIL, 45 unselected**. The fixture counted only guest modules, but `/reload` reports the whole registry including its builtin owner (actual4, expected3). Only the expected unique acknowledgements were corrected to4/5/2; no runtime/count policy/timeout change. Corrected target (`/tmp/pi-plg07-cli-target-v2.log`): **3 PASS/45 unselected**. RPC child settlement then uses `close` so stdout is fully drained before opening another process.

Final owning group (`/tmp/pi-plg07-cli-final-owners.log`): **three files/94 tests PASS**, exit 0. An earlier command in `/tmp/pi-plg07-cli-final.log` matched only the two CLI process/admin owners (**78 PASS**); its nonexistent Core-loader selector contributes no loader evidence. The final command above correctly selects the actual CLI loader owner (16 tests). Final workspace/parity typecheck passes (`/tmp/pi-plg07-cli-types-final.log`), exit 0; docs/diff checks pass separately. Failed targeted attempts remain failures, not globally green campaigns.

**Bounded CLI/RPC lot validated. PLG-07 and PLG-03 remain PARTIAL; PLG-01 remains DONE. Audit: IN PROGRESS — 10/56 closed (17.9%), 46 open (28 PARTIAL, five ABSENT, 13 TO BE DEFINED).**

Local package updates deliberately mean editing their source and explicitly reloading/restarting; automatic local-source update remains unsupported. Managed npm update/remove is separately proved through HTTP in §21. Browser update/remove remains separate; no network installation, temporary package policy, arbitrary closure-state retention or exhaustive source/scope matrix is inferred.

## 23. PLG-07 — Real Browser Local Replacement and Remove

### Scope and native effects

Baseline `1636c337` is clean. The existing live browser scenario now has two serial variants sharing its synthetic local-package fixture and real composer checks. Serial execution is intentional because both replace the same Server executable generation. Each has three real runs in one session, then a full page reload preserving three users/five assistants with inert script-shaped content and no retired widget.

- **Disable variant:** retains §20's four-kind resource inventory, exclusions, explicit skill instruction reading and slash-prompt expansion. Actual Settings disable still leaves the admitted hook/widget live; explicit reload withdraws them.
- **Update/remove variant:** after initial factory admission, local module bytes are changed from `NATIVE-EXTENSION-ANSWER` to `UPDATED-EXTENSION-ANSWER`. The first real composer run still executes the original answer, proving disk edits alone do not replace code. Real Settings reload imports/runs the changed factory; its exact trace is `import,factory,import,factory`. The browser then confirms the actual Remove dialog; the successful API response/DOM lose the package but the local source bytes remain unchanged. A second composer run in the same existing session executes the changed answer and widget despite catalogue removal. Only a subsequent actual Settings reload retires them; a third run produces plain Mock output and no widget. Durable earlier answers remain visible after full page reload.

This is native local-source editing/reload, not a browser npm update certificate. Managed npm update and in-flight authority have their independent real HTTP receipt in §21; the unchanged intercepted Settings regression separately retains frontend update/check/action coverage. No new network installation path or source grammar is added.

### Failed evidence, scoped correction and validation

The first expanded six-run chain failed after its third run while reopening Settings (`/tmp/pi-plg07-browser-final.log`), with HTTP429 UI evidence. The identical command/candidate reproduces (`/tmp/pi-plg07-browser-reproduction.log`, context `/tmp/pi-plg07-browser-reproduction-context.md`): **one real FAIL/one mocked PASS** each time. That six-run chain is not qualified as passing.

Splitting the evidence into the two short variants preserved the assertions without changing quota/timeouts, but the second variant then failed before installation: `/tmp/pi-plg07-browser-split.log`, **two PASS/one FAIL**. Same scenario/candidate with tracing reproduces that result (`/tmp/pi-plg07-browser-split-trace.log`, original traces `/tmp/pi-plg07-browser-traces.tar`). The pre-case reservation observed only35 protected reads remaining and returned after its estimated wait while the server still had not reset that counter; the browser consequently hit the genuine300-read bucket. This is admission evidence, not a package execution failure or a repaired production limiter.

The existing `test-budget.ts` now re-reads server counters after waiting and admits the next body only when its existing reservations are available. Its70-second fixture timeout, reserve200/60, server300/120 limits and case assertions are unchanged. A minimum one-second wait handles a still-low counter whose reset estimate is already past on the caller clock. No case body, provider run or failed browser action is retried. There is no new framework.

```bash
make test-e2e E2E_ARGS='e2e/extension-execution-live.spec.ts e2e/settings.spec.ts -g "native package Settings|gère les plugins npm/git/path" --retries=0 --trace=on'
make typecheck
```

Final **three Chromium cases PASS, zero retries**, exit 0 (`/tmp/pi-plg07-browser-qualified.log`), and workspace/parity types PASS (`/tmp/pi-plg07-browser-qualified-types.log`). Qualified traces `/tmp/pi-plg07-browser-qualified-traces.tar` contain **zero HTTP429**. Their preflight counters concretely show low36→35→fresh for the second native case and30→29→fresh for the intercepted control; the additional admission check, not a passing retry, prevents early entry. Docs/diff checks pass separately.

**Bounded browser lot validated. PLG-07 and PLG-03 remain PARTIAL; PLG-01 remains DONE. Audit: IN PROGRESS — 10/56 closed (17.9%), 46 open (28 PARTIAL, five ABSENT, 13 TO BE DEFINED).**

Before parent closure, the completion audit still needs a specific malformed installed-package metadata check through reload entrypoints that do not first invoke Core's package validator. Syntax/factory rejection alone is not evidence for that discovery failure. No global browser/parity campaign, historical failure repair, clock/toolchain fix or complete source/scope matrix is claimed.

## 24. PLG-07 — Reject Invalid Package Discovery and Close Native Lifecycle

### Reproduced defect and bounded repair

Baseline `f025e81c` is clean. Completion review identified a distinct uncovered path: executable syntax/factory rejection does not prove rejection of an installed package whose `package.json` becomes unreadable. Core package reload validates that metadata, but `/agent/reload` and CLI loader discovery formerly used a best-effort getter that silently omitted invalid packages. An inventory failure could therefore look like intentional source removal.

The existing managed HTTP case now corrupts the installed manifest while version 1's tool waits. `/plugins/reload` correctly returns409/`PLUGIN_RELOAD_FAILED`, but `/agent/reload` originally returns200 with `errors:[]`. The exact frozen selector/candidate reproduces that false-success failure: `/tmp/pi-plg07-metadata-red.log` and `/tmp/pi-plg07-metadata-red-reproduction.log`, each **one FAIL/27 unselected**, exit2. This is a reproduced PLG-07 defect, unlike the earlier fixture assumptions in §21.

Core's existing resource getter gains an optional `rejectInvalid` mode, propagated by `getEnabledExtensionFiles`. It emits a fixed body-free error when an active trusted package cannot be inventoried. CLI/Server use it only after their initial bootstrap; runtime discovery errors reject the candidate through the existing loader rollback path. Disabled/untrusted records still skip discovery, so intentional withdrawal, cleanup and trust revocation remain possible. Initial startup retains its previous best-effort isolation. No persisted schema, API route, network permission, lifecycle-script policy, RPC reload capability or external dependency changes.

The native contract documents this distinction. One focused Core case proves default isolation of a bad package beside a good one, strict failure and strict success after disabling the broken record. The existing HTTP lifecycle case proves both reload entrypoints, preserved pending work/old command, no epoch clear and private-body omission. The two existing terminal lifecycle variants now corrupt package metadata as well as executable syntax, keep the actual previous tool result8 after each failure, repair it, then complete real removal/withdrawal. RPC retains its distinct restart controls.

### Whole-criterion completion audit

| Explicit PLG-07 requirement | Evidence supporting closure |
|---|---|
| Install → actual executable availability | §17 actual CLI installation/print/JSON/RPC/installed tool effects; §18 HTTP installation and emitted Server saved package; §§19/20/23 actual Settings installation, passive trace, explicit factory admission and real composer effects. §21's HTTP session predates installation and uses a fixed session tool selection |
| Disable is not unload; explicit reload withdraws | §18 actual HTTP tool dispatch before/after disable/reload with the same tool name still allowed; §§19/23 real checkbox, continuing hook/widget, then plain Mock/no widget only after reload. §17 separately proves saved empty filters consumed on fresh CLI startup |
| Update → replacement, not just version metadata | §21's real managed npm updates2/3 reject syntax/factory and retain version1; valid4 still needs explicit reload, then a real tool run executes4. §22/24 real terminal local TypeScript/dependency bytes7→8 and repaired third dependency; §23 real browser local bytes remain old before reload and execute the updated answer afterward. Local edits are deliberately not automatic package-manager updates |
| Remove → owned files/state versus live code | §21 actually removes the owned managed tree but command4/pending tool remain until reload. §§22/24 actual CLI local removal preserves source bytes and still executes8 until terminal reload or RPC restart. §23 actual Remove confirmation loses the catalogue/DOM record, preserves local bytes and still executes the updated hook/widget before explicit retirement |
| Reload/restart reaches native host consumers | Regular/fullscreen real PTYs; real RPC process exit/restart with the same durable session; emitted Server fresh-service/reload and public-Core child-process controls; actual browser Settings controls. The mocked Settings update/check regression is a separate frontend receipt, not a managed npm browser certificate |
| Old sessions and durable history | §21 session created before package installation, reused across replacement/removal; §22/24 provider explicitly checks the original assistant response in its request after RPC process restart; §§19/23 fixed browser session IDs, exact per-run counts, inert earlier messages and absent retired widgets after full page reload |
| In-flight work and stale authority | §21 actual version1/version4 tools wait for native dialogs. Successful generation boundaries settle each once; held providers prove old callbacks cancel while runs are still active, journal sequences do not change for late callbacks and HTTP responses are404. Persisted tool results carry the executed version and cancellation. Existing generation HTTP/public-process controls separately cover failed workspace safety clearing |
| Failed candidates retain old generation | Syntax and rejecting factory with old command/source owner, unchanged request snapshots, additional authorized callbacks and no epoch clear (§21). Invalid installed-package metadata now rejects both public HTTP paths and real terminal reload (§24). Core validates best-effort startup versus strict reload/disabled cleanup. Factory rollback restores factories by re-execution, not JavaScript function identity or arbitrary Node side effects |
| Withdrawal is not masked by changed selection | HTTP uses the same explicit session allow-list naming the removed tool; the terminal/RPC independent provider keeps the same native settings and asserts builtin `read` survives while the package tool disappears physically. Browser sends the same proof input before/after retirement and keeps old history rather than deleting evidence |

The requirements above have actual artifacts, not only inventory/schema assertions. This closes PLG-07's bounded native lifecycle contract; it is not certification of every source/scope/version combination, foreign wrappers, cross-process retention of live registries, arbitrary Node-effect rollback or batch transaction policy. PLG-02/04/05/06/09 retain their own unresolved requirements.

### Final Docker validation

```bash
make test TEST_ARGS='packages/core/src/plugins/plugin-service.test.ts packages/server/src/api/npm-settings-http.test.ts packages/cli/src/cli/typescript-extensions-process.test.ts -t "isolates invalid startup|managed package update/remove|package lifecycle"'
make test TEST_ARGS='packages/core/src/plugins/plugin-service.test.ts packages/cli/src/cli/typescript-extensions-process.test.ts packages/cli/src/cli/package-command.test.ts packages/cli/src/extensions/extension-loader.test.ts packages/server/src/api/npm-settings-http.test.ts packages/server/src/api/queue-generation-http.test.ts packages/server/src/api/queue-generation-process.test.ts packages/server/src/api/typescript-extensions-process.test.ts packages/server/src/runtime/configured-plugin-service.test.ts'
make test-e2e E2E_ARGS='e2e/extension-execution-live.spec.ts e2e/settings.spec.ts -g "native package Settings|gère les plugins npm/git/path" --retries=0'
make typecheck
```

Corrected target: **five PASS/89 unselected** (`/tmp/pi-plg07-metadata-target.log`). Final owning group: **nine files/151 tests PASS** (`/tmp/pi-plg07-closure-tests.log`). Final browser requalification on the repaired product: **three Chromium cases PASS, zero retries** (`/tmp/pi-plg07-closure-browser.log`). Workspace/parity types PASS (`/tmp/pi-plg07-metadata-types.log`). All exit0. Docs/diff and 56-ID/status/surface inventory checks pass separately. Earlier RED, interrupted and rate-limited attempts remain recorded, not silently promoted to green; no complete installed/parity/browser campaign or upstream runtime certification is claimed.

### Outcome and remaining arbitration

**PLG-07: DONE. PLG-01: DONE. PLG-03: PARTIAL. Audit: IN PROGRESS — 11/56 closed (19.6%), 45 open (27 PARTIAL, five ABSENT, 13 TO BE DEFINED).**

PLG-03's saved native declaration-to-install-to-load path has separate CLI/API/Web evidence. Closing that entire criterion still needs a user decision on missing configured packages/startup installation, offline/network consent and temporary source/cache cleanup; missing-source startup diagnostics must follow that chosen policy. Neither automatic downloading nor a gap acceptance is inferred from the request to finish the treated lots. No further policy implementation starts before that arbitration.

## 25. PLG-03 — Approved Resolution Policy and Core Saved-Installation Recovery

### User arbitration

The user explicitly chooses configuration sufficient to reconstruct installations, network behavior like Pi, temporary invocation without permanent registration with a retained cache, and an encadré equivalent. This authorizes configured/explicit-temporary materialization outside offline without a new confirmation for each install, after project trust where applicable. Catalogue reads remain passive. Lifecycle scripts remain disabled; foreign Pi ABI/store compatibility and unrelated package policy changes are not approved.

The intended final behavior includes retrying missing installations at later startup/reload, isolating package failures, retaining usable temporary cache offline/on failed refresh, and refreshing unpinned temporary sources online. Those are acceptance requirements, not features all delivered by this sub-lot.

### Bounded implementation and uncovered behavior

Starting from clean `48f1b22a`, existing Core tests cover explicit managed install/update and rollback but not recovery from missing saved managed trees. Core now exposes `PluginService.restoreMissingPackages(context, signal?)` as a separate materialization action. No catalogue/resource getter invokes it.

- Snapshot request values before awaits, so caller mutation cannot turn an offline request into downloads.
- Consider only enabled/trusted visible records diagnosed missing. Offline returns a bounded reason without spawning npm/Git; unavailable local sources are reported rather than fabricated. Invalid metadata is not silently replaced as a repair policy.
- Reuse the existing staged installer/locked state publication. Fresh record/trust/enablement and installation existence are checked under the same lock; a competing resolver that already restored the tree is not fetched again.
- Restore from the saved source while retaining the same key, source, scope, installed-at origin, enablement and resource filters. Missing-root publication supports rollback even when no old directory exists; explicit update's existing behavior is preserved.
- Report per-package failure reasons without child output/private error text, continue with other records and allow retry on the next explicit resolution action. Abort stops further work.

One focused scenario reuses existing fixture/setup/runner mechanisms and synthetic package bytes. It proves passive read/no fetch, immutable offline request/no state publication, disabled/untrusted suppression, state-write failure rollback, successful restoration retaining empty extension filters, one failed/one successful restoration followed by retry, usable cache/no offline fetch, two independent services sharing the lock without duplicate installation, abort without spawning, and missing local-source diagnostics. No real registry/account or switch to live transports is added.

### Executed Docker validation

```bash
make test TEST_ARGS='packages/core/src/plugins/plugin-service.test.ts packages/cli/src/cli/package-command.test.ts packages/server/src/api/npm-settings-http.test.ts'
make typecheck
```

Final **three files/77 tests PASS**, exit0 (`/tmp/pi-plg03-restore-receipt.log`); workspace/parity types PASS, exit0 (`/tmp/pi-plg03-restore-receipt-types.log`). Earlier positive qualification snapshots are retained in `/tmp/pi-plg03-restore-{tests,final,qualified}.log`; no failed/interrupted application campaign occurred in this lot. The CLI/API cases are regression receipts for the reused explicit-update transaction, not evidence of automatic runtime restoration. Docs/diff checks pass separately.

### Limits and outcome

**Core sub-lot validated; PLG-03 remains PARTIAL. Audit: IN PROGRESS — 11/56 closed (19.6%), 45 open (27 PARTIAL, five ABSENT, 13 TO BE DEFINED).**

The policy decision is settled, not a blocker awaiting another approval. Remaining implementation: host startup/reload consumption and safe diagnostics, declarative `settings.packages` resolution, temporary-source selection/cache/refresh/cleanup, and actual CLI/API/browser effects. This lot neither migrates the package store nor automatically calls the network from an existing host or inventory path; managed Git uses the existing installer but has no new restoration-specific transport receipt here.

## 26. PLG-03 — Configured and Temporary Native Package Resolution

### Bounded implementation

Baseline `6a271c56` provides recovery but no automatic consumer. Existing installed-package scenarios do not cover configuration-only reconstruction, temporary remote selection, cache freshness/offline fallback or an active contributed provider after cache reload. This lot fills those gaps using existing synthetic runners, process fixtures, HTTP fixture and real browser journey; no live account/registry mode or foreign plugin adapter is added.

Core `resolveRuntimePackages` is an explicit materialization boundary, separate from getters. It restores missing saved records and resolves global/trusted-project declarations relative to their files. Native source identity selects declarations; project `autoload:false` only narrows a matching global selection. Filters intersect manifest and preceding filter layers. Readonly catalogue rows identify their authoritative configuration source. Caches live in `package-cache/` and `tmp/extensions/`, independently from permanent `plugins.json`; removing a selection leaves inert reusable cache, not a durable registration.

CLI startup, contributed-argv preparation, early JSON/RPC startup and live TUI reload consume resolution; prepared generations adopt it without a second refresh. Server startup/resource reload uses freshly loaded settings/trust and operation-local npm policy. Missing/failed packages warn and retry later. Failed missing saved records are omitted only from the current runtime selection, without changing durable enablement; invalid metadata still rejects executable reload. Structured reload warnings and catalogue diagnostics reach Web instead of reporting an unqualified success. `package list` uses passive cache discovery. GETs never install, update, import or call npm/Git. Configuration-backed Settings controls are readonly; unrelated installed-record operations retain those rows.

Unpinned temporary npm sources check available versions before staged replacement. Exact npm versions skip checks; Git refs refresh, while usable immutable cached commits need no refresh. Offline makes no remote attempt and retains usable bytes; failed refresh also retains them with a bounded diagnostic. Global temporary cache can be reused across cwd values. Existing installer locks, rollback, script suppression and abort cleanup remain shared; cancellation cannot publish a late runtime selection. Native Git grammar/commit installation remain PLG-02, not implicitly solved here.

### Requirement-to-evidence closure map

| PLG-03 requirement | Concrete native evidence |
|---|---|
| Configuration reconstructs installation; host consumes it | Core configured fixture installs from settings only; emitted CLI selects contributed provider/argv and executes its actual tool; real HTTP startup admits and executes `configured_package_probe` before final completion |
| Global/project trust, relative sources and filters | Core global/project fixture tests filter intersection, `autoload:false`, saved-trust revocation, malformed active declarations and isolated failures/retry; real browser uses a trusted project-relative package declaration and observes actual composer-driven effects |
| Temporary packages without durable declaration | Actual CLI `-e npm:` executes provider/tool versions and leaves permanent store absent/empty; subsequent invocation without `-e` does not admit it. Core temporary source tests also consume skills/prompts/themes; Git transport is synthetic, not an upstream runtime certificate |
| Retained cache, freshness, pins, offline and failed-refresh fallback | Core npm/Git scenarios assert transported revisions/versions, unchanged npm avoids reinstall, exact pins avoid probes, offline missing does not spawn, warm offline/failure retains bytes and cross-cwd cache reuse works; real print/JSON/RPC executes cached provider/tool results |
| Reload and withdrawal through actual hosts | Regular/fullscreen PTYs execute version3→4 and5→6 providers/tools after cache refresh and `/reload`; HTTP configuration removal/GET leaves admitted code until reload; Chromium configured variant proves declaration/reload/effect/withdrawal/history, separately from installed disable/update/remove controls |
| Safe diagnostics and cache failure lifecycle | Core abort/concurrent first install uses existing locks and final admission check; §25 retains state-write rollback evidence. Offline Server startup/reload reports missing declarations with zero package-manager executions; GET/list remain passive. Failed refresh keeps the previous usable tree; only cache remains after deselection |

### Reproduced failures and fixture corrections

Earlier attempts are retained, not counted as successful qualification. `/tmp/plg03-new-boundaries.log` exposed the HTTP fixture's missing trust for the run cwd; the synthetic workspace is now explicitly trusted. `/tmp/plg03-boundaries-current.log` ended with CLI child code `null` at passive listing; unchanged frozen-image/group reprise `/tmp/plg03-frozen-reproduction.log` did not repeat that failure and instead reached a missing contributed model in the separate early JSON/RPC host. That missing consumer was wired; no OS/toolchain cause is asserted from the unlogged signal.

`/tmp/plg03-boundaries-rpc.log` then failed because the PTY expected a verbose ready frame while requesting quiet startup. `/tmp/plg03-cli-hot.log` exposed regular-terminal Markdown underscore rendering; `/tmp/plg03-provider-rebind-target.log` later exposed the fullscreen literal-text difference. The fixture now requests verbose output and normalizes underscores only for terminal assertions; raw print/JSON/RPC results remain exact.

The real cache reload defect was reproduced with the same frozen image and seven-file command: `/tmp/plg03-owning-full.log` and `/tmp/plg03-owning-frozen-reproduction.log` each show **156 PASS/one FAIL**, with tool version4 returning to the retired version3 provider. CLI synchronization recreated provider registrations but retained the old selected instance. The bounded fix rebinds the selected owned registration by instance (not its possibly builtin transport type), preserving its selected model. Both PTYs now complete with the newly admitted provider/tool version. No timeout, retry budget or live transport was loosened.

Final review added two uncovered edges to the same scenarios: an orphan project `autoload:false` must not create a selection, and an explicit local package must honor its native manifest instead of also scanning the directory as loose modules. `/tmp/plg03-declaration-edge-red.log` and unchanged frozen-image reprise `/tmp/plg03-declaration-edge-reproduction.log` each record **two FAIL/69 unselected**. The orphan Core failure is a real selection defect; the local CLI probe also used an invalid object-shaped `registerOption` call, so its startup failure is not alone proof that the decoy ran. The Core delta branch now ignores a missing base; CLI package selectors no longer also enter loose-file discovery. The local probe now uses native `registerOption(name, definition)`, proves its contributed option and excludes a throwing decoy. `/tmp/plg03-final-receipt-tests.log` retains **250 PASS/one FAIL** on that fixture call before correction. The earlier 251-PASS snapshot remains `/tmp/plg03-closure-tests.log`, not the final receipt for these additional edges.

A final policy review distinguished missing-install failures from invalid metadata: strict reload must still reject the latter, but approved missing-install failure isolation must continue. The extended offline HTTP fixture initially used the wrong managed-path base (`/tmp/plg03-missing-isolation-target.log`: one FAIL/two PASS); corrected setup uses the existing `plugins/` root. Against the frozen pre-fix application with only this test overlaid, `/tmp/plg03-missing-isolation-red.log` and `/tmp/plg03-missing-isolation-reproduction.log` each show **one FAIL/29 unselected**, HTTP409 rather than200. Core now tracks failed missing-record keys in runtime selection only, excluding them from executable/resource candidates while retaining saved records and retrying later. Corrected target: **three PASS/49 unselected** (`/tmp/plg03-missing-isolation-fixed.log`). The earlier eight-file251 PASS after correcting local fixture syntax is `/tmp/plg03-qualified-tests.log`, before this final isolation follow-up.

### Executed Docker qualification

```bash
make test TEST_ARGS='packages/core/src/plugins/plugin-service.test.ts packages/cli/src/cli/typescript-extensions-process.test.ts packages/cli/src/cli/package-command.test.ts packages/cli/src/extensions/extension-loader.test.ts packages/cli/src/rpc/rpc-server.test.ts packages/cli/src/commands/handler.test.ts packages/server/src/api/npm-settings-http.test.ts packages/server/src/runtime/configured-plugin-service.test.ts'
make typecheck
make test-e2e E2E_ARGS='e2e/extension-execution-live.spec.ts e2e/settings.spec.ts -g "native package Settings|gère les plugins npm/git/path" --retries=0'
```

Final **eight files/251 tests PASS**, exit0 (`/tmp/plg03-completion-tests.log`); workspace/parity types PASS, exit0 (`/tmp/plg03-types-qualified.log`); **four Chromium cases PASS, zero retries**, exit0 (`/tmp/plg03-browser-final.log`). The configured browser variant also passed alone (`/tmp/plg03-browser-configured.log`). Docs/diff/inventory checks are separate. No full installed executable, global parity/runtime or upstream certification is inferred; earlier installed receipts retain their original scope.

**PLG-03: DONE for the approved native effects. Audit: IN PROGRESS — 12/56 closed (21.4%), 44 open (26 PARTIAL, five ABSENT, 13 TO BE DEFINED).** PLG-04 receives bounded configured identity/filter evidence but wider independently installed scope precedence stays PARTIAL; source grammar/ref transport, dependency/build policy and executable custom UI remain separate criteria.

## 27. PLG-04 — Core Selection Before Inventory

The user approves seven selection/failure decisions in §5; only the selection portion is delivered in this bounded lot. Existing coverage exercised configured filter deltas, but separately installed scopes could both contribute the same package's resources. A new scenario uses the existing synthetic npm fixture with versions1/2 in separate managed scopes. `/tmp/plg04-selection-red.log` and the identical frozen-image selector `/tmp/plg04-selection-reproduction.log` each record **one FAIL/22 unselected**: two extension locations instead of one.

Core now selects trusted enabled persistent records by native source identity before any resource-kind lookup, prompt-body resolution or reload blocking check. Project wins across the whole package; empty project prompt/extension filters do not expose global resources. Disabling the project or revoking its trust permits the eligible global installation; neither installations nor their filters are removed. Passive catalogue metadata keeps both installed records, while aggregate resource totals reflect selected sources. The explicit missing-install repair helper retains its all-enabled-record maintenance semantics rather than changing that separate action into a selection operation.

Temporary sources use a distinct resolution set: they no longer replace configured entries by package identity, their paths precede persistent paths, actual extension paths still deduplicate, and temporary catalogue keys do not collide with durable global keys. A missing configured project declaration retains its identity mask even when it cannot materialize. Same-scope configured declarations retain their existing precedence over separately administered records.

The scenario checks all four resource kinds, prompt filtering, enable/disable, trust revocation, retained records, temporary+project path ordering and removal of the temporary selection. It also feeds selected files to the real Core module loader: the contributed `scope-proof` command returns version2, then version1 after project disable and actual loader reload. This is an in-process Core consumer, not a fresh CLI/API/browser coexistence receipt.

Initial expanded regression output `/tmp/plg04-selection-tests.log` records80 PASS/three FAIL: two older expectations conflict with approved scope selection/maintenance, plus one CLI child failure with empty stderr. After preserving the explicit restoration helper and updating selection expectations, `/tmp/plg04-selection-qualified.log` records82 PASS/one FAIL on another old global-extension fallback assertion. CLI's earlier empty-stderr failure did not repeat in that same three-file reprise; no OS cause is asserted or toolchain fix claimed. The remaining expectation now checks zero extensions under the enabled project's empty extension filter, then global recovery after disable. These failed attempts are not promoted to passing receipts.

```bash
make test TEST_ARGS='packages/core/src/plugins/plugin-service.test.ts packages/cli/src/cli/package-command.test.ts packages/server/src/api/npm-settings-http.test.ts'
make typecheck
```

Final **three files/83 tests PASS**, exit0 (`/tmp/plg04-lot1-tests.log`); workspace/parity types PASS, exit0 (`/tmp/plg04-lot1-types.log`). Docs/diff checks are separate. The command loader still has its previous collision/failure policy: ordered resource paths alone do not establish approved coexistence or permissive reload. Remaining implementation includes per-kind registration precedence, failed-extension isolation, conventional manifest fallback and separate actual host effects/diagnostics/withdrawal qualification.

**PLG-04 remains PARTIAL. Audit: IN PROGRESS — 12/56 closed (21.4%), 44 open (26 PARTIAL, five ABSENT, 13 TO BE DEFINED).**

## 28. PLG-04 — Conventional Package Discovery on Invalid Metadata

Following clean `54110afb`, the next bounded lot implements arbitration point6 without weakening filesystem admission. The existing Core inventory scenario previously required malformed JSON to reject strict reload; it now includes a conventional extension excluded by the original explicit manifest. `/tmp/plg04-manifest-red.log` and identical frozen-image reprise `/tmp/plg04-manifest-reproduction.log` each record **one FAIL/22 unselected**: the conventional extension is not discovered under the old policy.

`PluginService` now treats malformed JSON/non-object metadata as unavailable declarations and uses conventional directories. Non-array/non-string-array resource fields are ignored while valid fields continue to work. Missing metadata retains ordinary convention semantics; EACCES/EPERM is diagnosed as unavailable metadata. A bounded `PLUGIN_MANIFEST_FALLBACK` warning contains no resource/manifest body. Native user filters still narrow resources. Per-kind absent/ignored-field behavior retains AiHarness convention semantics, not a Pi manifest adapter.

Stable regular-file checks, symlink/hardlink refusal, byte/pattern limits, path confinement and changed-file checks remain fatal. The Core scenario proves strict discovery still rejects a symlinked manifest and permits disabled-source cleanup. The old managed HTTP and real regular/fullscreen lifecycle scenarios now corrupt the byte bound rather than JSON syntax to continue testing their safety-rejection/authority-retention contract; historical §24 malformed-JSON rejection is intentionally superseded by the approved policy, not claimed unchanged.

The initial two-file group `/tmp/plg04-manifest-tests.log` records **52 PASS/one FAIL** on the old HTTP409 expectation for malformed JSON. After changing that safety control to an over-limit manifest, `/tmp/plg04-manifest-qualified.log` records **53 PASS**. Final Docker receipt:

```bash
make test TEST_ARGS='packages/core/src/plugins/plugin-service.test.ts packages/cli/src/cli/typescript-extensions-process.test.ts packages/server/src/api/npm-settings-http.test.ts'
make typecheck
```

**Three files/102 tests PASS**, exit0 (`/tmp/plg04-manifest-receipt.log`); workspace/parity types PASS, exit0 (`/tmp/plg04-manifest-types.log`). This proves package inventory fallback and actual host safety regressions, not successful execution of every extension under corrupt metadata: Node/module/dependency admission may independently fail. Standalone directory manifests keep their separate loader safety contract. Import/factory failure isolation, co-loaded registration precedence and dedicated host coexistence effects remain required before criterion closure.

**PLG-04 remains PARTIAL. Audit: IN PROGRESS — 12/56 closed (21.4%), 44 open (26 PARTIAL, five ABSENT, 13 TO BE DEFINED).**

## 29. PLG-04 — Explicit Core Package-Extension Failure Isolation

Starting from clean `30737bda`, existing loader tests cover transactional rollback but not committing healthy package files while retiring failures. The new focused scenario uses that same loader owner and ordinary temporary JS modules. `/tmp/plg04-isolation-red.log` and identical frozen-image reprise `/tmp/plg04-isolation-reproduction.log` each record **one FAIL/16 unselected**: the old generation is retained rather than healthy candidates committed.

Core `ExtensionModuleLoaderOptions.isolatedPackageFiles` accepts a host-owned file selection, never an extension/model flag. Only selected import/factory errors are handled: failed factories use existing partial-registration cleanup, valid candidates commit and previous handlers are retired without fallback. Report both committed generation and per-file errors; managed IDs contain only successful factories. Registry `replaceManaged` retains atomic rollback by default and permits an explicit host candidate-error handler. Discovery errors and non-package errors still reject atomically, including errors after earlier package failures; physical Node effects are not rolled back.

The scenario loads an old command, replaces it with syntax-failing/factory-failing/healthy package files, verifies two reported errors with one committed healthy file, removes old/partial commands and retains the healthy command. A subsequent non-package syntax failure still refuses replacement and retains the preceding command. This uses real Core factory loading through the CLI facade, not an actual CLI/server opt-in receipt.

```bash
make test TEST_ARGS='packages/cli/src/extensions/extension-loader.test.ts packages/core/src/extensions/extension-registry.test.ts packages/server/src/api/npm-settings-http.test.ts'
make typecheck
```

**Three files/60 tests PASS**, exit0 (`/tmp/plg04-isolation-tests.log`); workspace/parity types PASS, exit0 (`/tmp/plg04-isolation-types.log`). Default HTTP behavior is regression coverage only: CLI/RPC/Server have not yet supplied this option. Per-kind collision semantics, actual host composition/diagnostics and cross-boundary effects/withdrawal remain unfinished.

**PLG-04 remains PARTIAL. Audit: IN PROGRESS — 12/56 closed (21.4%), 44 open (26 PARTIAL, five ABSENT, 13 TO BE DEFINED).**

## 30. PLG-04 — Opt-In Owned Contribution Coexistence

Baseline `8c4247af` can isolate a package file but still treats duplicate registrations as factory errors. The new focused registry scenario exercises two host-opted package factories with the same option, command, tool and provider plus independent hooks. `/tmp/plg04-collisions-red.log` and identical frozen-image reprise `/tmp/plg04-collisions-reproduction.log` each record **one FAIL/13 unselected** under the old duplicate-refusal policy.

Core registry load/candidates now accept host-owned `packageContributions`; the loader supplies it only for explicitly isolated package files. Default and mixed non-package duplicates still reject. Owned registration layers select the first tool/option, disambiguate command invocations with numbered suffixes and select the last native provider definition. This follows the reviewed pinned Pi runner's first tool/flag selection and command invocation disambiguation; Pi's defined-field provider configuration merge is not a foreign configuration/factory ABI promise. Native provider factories remain factory-bound and are never spliced together. Hooks from both factories remain registered in order.

Unloading removes only the owner's layer and promotes surviving definitions. A single registry-owned provider routing entry prevents duplicate global factory registration while preserving reserved provider names and cross-registry refusal. Last removal withdraws it. Option ownership/counts, idempotent disposal and type-safe surviving values remain guarded. UI, virtual-model and MCP registrations retain their existing native admission rules. Structured collision diagnostics report kind/name/owners; loader diagnostics may coexist with a committed healthy generation.

The scenario proves both command invocations, first tool/flag metadata, last provider, both before-agent hooks, withdrawal in both orders, no leftover global provider and cleanup after an additional provider-registering factory throws. Initial post-change `/tmp/plg04-collisions-tests.log` records60 PASS/one FAIL because the new fixture read `runBefore().input` instead of native `runBefore().data.input`; correcting the assertion does not alter hook behavior.

```bash
make test TEST_ARGS='packages/core/src/extensions/extension-registry.test.ts packages/cli/src/extensions/extension-loader.test.ts packages/server/src/api/npm-settings-http.test.ts'
make typecheck
```

Final **three files/61 tests PASS**, exit0 (`/tmp/plg04-collisions-qualified.log`); workspace/parity types PASS, exit0 (`/tmp/plg04-collisions-types-final.log`). Host adapters still have not opted package files into the new policy, so these are Core/facade coexistence receipts and default HTTP regressions, not actual CLI/API/Web coexistence acceptance. Host binding, truthful partial-generation responses, real resources/tools/commands, stale authority and separate browser qualification remain required.

**PLG-04 remains PARTIAL. Audit: IN PROGRESS — 12/56 closed (21.4%), 44 open (26 PARTIAL, five ABSENT, 13 TO BE DEFINED).**

## 31. PLG-04 — Host Consumption, Resource Priority and Closure

### Bounded host implementation

Baseline `979eb265` has validated Core primitives but no host opt-in. CLI contributed-argv preparation, normal startup/reload and early JSON/RPC now classify selected package files with `isolatedPackageFiles`; Server resource reload composes the same selection. Default SDK/non-package admission remains atomic. Discovery selectors sort paths, so the loader explicitly restores package resolution order before importing factories. This is essential: otherwise temporary and project factories co-load in reverse precedence despite correct Core resource paths.

Native reload DTOs expose `committed` independently from diagnostics. Successful partial package generations retire old handlers/interactions; rejected unsafe/non-package candidates retain their distinct safety behavior. Settings displays skipped-extension/collision errors as warnings without falsely claiming the preceding generation survived or requiring restart for a committed partial generation. Agent reload retains its structured error notice. Existing explicit package update/remove state/file transactions remain unchanged.

Resource locations identify temporary package origin. CLI/RPC ResourceManager composition gives temporary skills/prompts their own package provenance and priority, including automatic-discovery suppression; the first temporary package wins same-name resources. Theme composition preserves equivalent explicit temporary ordering and `--no-themes` behavior. No new source syntax, package-manager permission, credential transport, executable UI or foreign manifest/provider-config adapter is added.

### Requirement-to-evidence map

| Approved PLG-04 decision | Concrete evidence |
|---|---|
| 1. Enabled trusted project replaces global identity | Core separately managed versions1/2 select one location for each of four resource kinds and a real loaded command returns2. Authenticated HTTP installs both scopes and actual command changes1→2 only after reload; real model execution reaches the selected package tool |
| 2. Disabled project permits enabled global recovery | Core command becomes1 after disable/reload, filters and both records remain. HTTP commands exercise2→1→2. Browser actually disables and re-enables the project installation, observes the global hook/widget appear and disappear and retains durable chat history |
| 3. Import/factory errors skip failed extension, not restore global/whole generation | HTTP project factory registers a partial command then throws: reload reports committed partial generation, partial/old commands disappear, healthy same-package command survives and global counterpart stays masked. A live tool dialog is cancelled once, old requester returns cancelled and stale HTTP response is404. Subsequent project syntax error also leaves healthy entry active. Real regular/fullscreen CLI syntax failure now withdraws that package's tool/hook instead of restoring it; emitted Server package variant separately confirms withdrawal |
| 4. Whole-package mask, not per-kind global completion | Core project empty prompt/extension filters do not expose global resources. Browser installs the same local source in both scopes, prepares an empty project extension filter through the actual native CLI (Settings has no filter editor/API), then proves enabled project masks global code even though global remains enabled. Disabling permits global code; re-enabling withdraws it again |
| 5. Enabled missing project stays selected, no implicit global fallback | Strengthened Core selection scenario removes the project managed tree, resolves offline, observes bounded offline failure, empty strict executable discovery and still-enabled global record. PLG-03's isolated missing-resolution and retry machinery is retained |
| 6. Invalid manifest uses conventional discovery, safety remains | §28 positive conventional discovery, valid remaining fields, fixed body-free warning and symlink refusal. HTTP/real CLI retain over-limit manifest rejection/old authority. The new policy intentionally supersedes historical malformed-JSON atomic refusal, not filesystem/byte/path safeguards |
| 7. Explicit temporary sources co-load first with per-kind precedence | Real print/JSON/RPC invokes project provider2 with temporary tool1.2.3, proving both factories and first-tool/last-provider selection. Contributed argv survives duplicate options; `--no-extensions` retains only explicit temporary code. Core registry executes both numbered commands, both hooks and owned provider/tool withdrawal. ResourceManager reads first temporary skill/prompt bodies over persistent alternatives with discovery enabled/disabled; both genuine PTYs select a temporary package theme under `--no-themes`. Permanent state contains only the independently installed project record, never temporary declarations |

The browser case uses real Settings installs/toggles/reload and composer effects, not intercepted endpoints. Its CLI filter preparation targets the synthetic server profile shared through Playwright metadata; no personal store/account is read and no public API is invented for an absent filter editor. Native UI/virtual-model/MCP registration guards and other unresolved PLG API policies remain separate from those source/resource/registration precedence receipts.

### Reproduced incidents and fixture corrections

The first three-file target `/tmp/plg04-hosts-first.log` reports one failed suite from a new HTTP-fixture ternary typo plus one failed CLI case/one passing resource case. Identical frozen-image reprise `/tmp/plg04-hosts-reproduction.log` repeats both. The HTTP parse typo is fixture-only. The CLI result genuinely reverses precedence (`PACKAGE_1.2.3:TOOL_2.0.0` rather than `PACKAGE_2.0.0:TOOL_1.2.3`) because shared selector discovery sorts paths. Restoring host package order before factory loading fixes it. Corrected target: **three PASS/88 unselected** (`/tmp/plg04-hosts-target-fixed.log`).

The first browser group `/tmp/plg04-browser-first.log` reports **four PASS/one FAIL**: filter preparation attempted unsupported HTTP action `configure` and correctly received400. This was not a product policy regression. The fixture now uses actual CLI `package configure --extensions=` with the synthetic Playwright data directory. The isolated corrected scope case passes (`/tmp/plg04-browser-scope-fixed.log`), then the complete five-case group passes below with zero retries. No endpoint, quota or timeout was weakened. Earlier RED/failed receipts remain failed; the older same-candidate ordering and metadata incidents remain in §§27–30.

### Executed Docker qualification

```bash
make test TEST_ARGS='packages/core/src/plugins/plugin-service.test.ts packages/core/src/extensions/extension-registry.test.ts packages/cli/src/extensions/extension-loader.test.ts packages/cli/src/cli/typescript-extensions-process.test.ts packages/cli/src/cli/package-command.test.ts packages/cli/src/rpc/rpc-server.test.ts packages/cli/src/commands/handler.test.ts packages/cli/src/resources/resource-manager.test.ts packages/core/src/themes/theme-sources.test.ts packages/cli/src/cli/theme-sources-process.test.ts packages/server/src/api/npm-settings-http.test.ts packages/server/src/api/typescript-extensions-process.test.ts packages/server/src/runtime/configured-plugin-service.test.ts'
make typecheck
make test-e2e E2E_ARGS='e2e/extension-execution-live.spec.ts e2e/settings.spec.ts -g "native package Settings|gère les plugins npm/git/path" --retries=0'
```

Final **thirteen files/338 tests PASS**, exit0 (`/tmp/plg04-final-owning.log`); workspace/parity types PASS, exit0 (`/tmp/plg04-final-types.log`); **five Chromium cases PASS, zero retries**, exit0 (`/tmp/plg04-browser-qualified.log`). Earlier owning snapshot336 PASS (`/tmp/plg04-hosts-full.log`) predates the added temporary-theme controls; the strengthened missing-project/temporary-theme target has three PASS/54 unselected (`/tmp/plg04-remaining-targets.log`). Docs/diff and 56-ID/status/surface inventory checks are separate. No full installed distribution, global parity/runtime, upstream execution or complete plugin-API compatibility campaign is inferred.

**PLG-04: DONE for the approved native selection/failure/coexistence scope. Audit: IN PROGRESS — 13/56 closed (23.2%), 43 open (25 PARTIAL, five ABSENT, 13 TO BE DEFINED).**

## 32. PLG-02 — Native Source Versions and Full Git Commit Pins

**2026-11-23 — PLG-02: DONE.** This closes representative native source installation/version pinning, not Pi source punctuation, stores or executable ABI. PLG-05 dependency/build policy remains separate; npm lifecycle scripts remain disabled. No new protocol, allowed host, credential input or full-history fallback is introduced.

### Reproduction and implementation

The original real-repository scenario fails at `git clone --branch <full SHA>` after branch/tag controls succeed. `/tmp/plg02-git-red.log` and its identical frozen-image reprise `/tmp/plg02-git-reproduction.log` each retain one FAIL/23 unselected. The frozen image is `ai-harness:test-latest-run-1795458038098255918`; the failure is an unknown branch, not a parser refusal or OS/toolchain diagnosis.

Core `plugins/plugin-service.ts` now treats full 40/64-hex refs as immutable commit pins: initialize a matching SHA-1/SHA-256 staging repository, add the already-validated origin, fetch only that commit at depth one, and check out `FETCH_HEAD` detached. Verify HEAD's format and equality to the requested hash before publication. Named branches/tags retain their shallow clone path. Pinned update checks compare the installed revision without `ls-remote`; explicit update still stages the requested commit. Retained temporary cache pin comparisons are case-insensitive. Every subprocess retains existing fresh policy checks, timeout and abort forwarding; failures use existing cleanup/state rollback.

### Requirement-to-evidence map

| Requirement | Executed evidence |
|---|---|
| npm exact version, dist-tag and semver range | New existing-owner scenario invokes real npm pack/install/view against a synthetic loopback packument and tarballs: `1.2.3`, `next` → `1.9.0`, `^1.0.0` → `1.9.0`, not latest `2.0.0`. Selected installed native commands return the selected version; all four resource inventories remain present |
| Actual Git branch/tag installation | Real disposable repository has three distinct commits: native shorthand `#main` selects the third, annotated `#release-v1` selects the second; loaded native commands return the selected bodies |
| Full commit installation rather than parser acceptance | Full SHA-1 selects the older first commit, absent from advertised branch/tag tips; a separate real SHA-256 repository exercises a full 64-hex pin. HEAD metadata matches each requested revision |
| Actual host consumption | Real emitted CLI `package install git:https://github.com/example/disposable-plugin.git#<SHA> --global --approve --json`, then offline mock-model print emits the old commit's `COMMIT_FIRST` hook output. Standalone `package check --approve --json` returns up-to-date without new clone/fetch/remote-ref queries; local workspace Git inspection is allowed |
| Passive reads and disabled lifecycle scripts | Catalogue calls leave npm HTTP/Git command counters unchanged. A real npm postinstall marker stays absent. Synthetic HOME, empty npm user/global configuration and isolated Git configuration avoid personal credentials/stores |
| Failure cleanup and retained authority | Missing npm tag and unavailable Git hash reject without installed records or staging/backup/lock debris. Injected pinned-fetch failure during update preserves saved state bytes and old revision; a later explicit update still installs the same pin |
| Source/security boundaries and other native consumers | Existing Core source/host/credential/path/trust tests, standalone CLI package scenarios, authenticated HTTP npm/settings cases and emitted CLI extension scenarios are rerun as complete owning files; no source allow-list or trust rule is relaxed |

The Git transport adapters translate only the fixed synthetic admitted URLs to disposable local bare repositories; they are not live GitHub/TLS/account evidence. npm transport is genuinely loopback. Core command invocation, actual CLI subprocess effects and pre-existing HTTP regressions are distinct receipts. No new browser or genuinely installed outside-checkout campaign is claimed.

### Qualification and preserved attempts

- `/tmp/plg02-transports-target.log`: two FAIL, including npm 12's keyed pack JSON envelope and the new multi-process scenario inheriting the five-second unit default. The scenario now has its own explicit bound; existing test/product budgets are unchanged.
- `/tmp/plg02-transports-fixed.log`: two FAIL. Shared pack/install cache prevented the intended HTTP tarball-fetch assertion; caches are now separate. The print child waited on its parent-owned piped stdin; the fixture now ends that input, rather than changing CLI input behavior or retrying it.
- `/tmp/plg02-owning-tests.log`: 134 PASS/one FAIL. Its CLI assertion incorrectly forbade harmless local workspace Git inspections; it now forbids only new clone/fetch/remote-ref queries. No network policy is weakened.
- `/tmp/plg02-final-tests.log`: earlier candidate four files/135 PASS, before adding npm native-command effect assertions. It is not substituted for the final receipt below.
- `/tmp/plg02-closure-tests.log`: final four complete files/**135 PASS**, exit zero. `/tmp/plg02-closure-types.log`: workspace and parity typechecks PASS. Docs/diff and independent 56-ID/status/surface inventory checks PASS.

Executed final commands (Docker Makefile workflows):

```bash
make test TEST_ARGS='packages/core/src/plugins/plugin-service.test.ts packages/cli/src/cli/package-command.test.ts packages/server/src/api/npm-settings-http.test.ts packages/cli/src/cli/typescript-extensions-process.test.ts'
make typecheck
```

**PLG-02: DONE for native source/version effects. Audit: IN PROGRESS — 14/56 closed (25.0%), 42 open (24 PARTIAL, five ABSENT, 13 TO BE DEFINED).**

## 33. PLG-05 — Explicit Pi-Aligned Policy Approval

**2026-11-24 — PLG-05: PARTIAL, implementation pending.** After an individual comparison of the pinned Pi behavior for scripts, peers and manager selection, the user explicitly requested alignment on all three points. The §5 decision records the full authorization and intentionally supersedes earlier script restrictions. It does not convert the existing implementation into delivered behavior or supply execution evidence.

Pinned Pi `core/package-manager.ts` selects npm/pnpm/Bun from configured executable/prefix argv, handles wrappers including a final `--`, and rejects ambiguous manager candidates. npm uses `--legacy-peer-deps`; pnpm disables auto peers, strict peers and strict dependency-build refusal; Bun omits peers. Git dependency installs additionally omit development dependencies for recognized managers. Pi does not force `--ignore-scripts`; execution still depends on each manager's rules/configuration.

Implementation must preserve immutable literal argv, fresh declaring-source trust at every process boundary, offline materialization, passive reads, credential filtering, bounded process cancellation and native resource admission. Installing native dependencies need not reproduce Pi's on-disk layout or import ABI. Real manager layout/identity and build/failure effects require evidence before closure.

No runtime tests or implementation credit are claimed by this policy-only checkpoint. **Audit: IN PROGRESS — 14/56 closed (25.0%), 42 open (25 PARTIAL, five ABSENT, 12 TO BE DEFINED).**

## 34. PLG-05 — Native Script Policy, Peers and Manager Arguments

**2026-11-24 — PLG-05: PARTIAL.** First bounded implementation of all three approved choices; this is not yet real pnpm/Bun dependency-layout or host-identity qualification.

Core `plugins/package-command.ts` selects the manager from captured literal executable/prefix arguments, matching pinned Pi's direct-name, final-`--` and unique-wrapper-candidate rules. Ambiguous wrappers fail with the existing value-free invalid-command error before any Git/npm process. The filtered environment no longer forces `npm_config_ignore_scripts`; inherited credential/config/loader channels stay filtered. Core `plugin-service.ts` seeds a private staging npm project and dispatches install arguments by manager:

| Manager | Package install | Git dependencies |
|---|---|---|
| npm | Prefix plus `--legacy-peer-deps`, no audit/fund, no forced script suppression | Production-only plus the same peer policy |
| pnpm | Prefix plus auto-peer/strict-peer/strict-dependency-build settings disabled | Production-only plus those settings |
| Bun | `--cwd` plus `--omit=peer` | `--omit=dev --omit=peer` |
| Opaque wrapper | Pi's npm-style package fallback | Pi's literal `install` fallback, without pretending its dialect is known |

Native npm retains `--package-lock=false` for staged managed trees; source-spec ordering remains compatible with existing literal wrappers. Every process retains immutable selection, fresh declaring-source trust, bounded output/deadline/cancellation and existing state/files rollback. The selected manager's own script authorization still applies: npm 12 does not run unknown dependency scripts by default, and this implementation does not add `--dangerously-allow-all-scripts` or bypass its allow-list.

### Evidence and preserved attempts

Existing coverage already protected literal argv, environment filtering, source trust/revocation, scoped maintenance and native lifecycle. The missing behaviors were manager-specific install selection, actual script-built resources and peer suppression. One added matrix covers npm/pnpm/Bun, `.cmd`/`.exe`, explicit and inferred wrappers, opaque fallback, production-only Git arguments and ambiguity refusal. The existing real npm loopback case now publishes build-needed packages: postinstall creates the selected native command, an impossible Core peer must not be fetched, and explicit synthetic operator npm configuration permits only that package's scripts. Exact/tag/range selections still execute the chosen version. A failing build preserves saved state bytes, old installed version and a successfully reloaded old command; its external marker intentionally survives rollback.

- `/tmp/plg05-policy-red.log` and frozen-image `/tmp/plg05-policy-reproduction.log`: two FAIL/24 unselected each, before implementation, against `ai-harness:test-latest-run-1795502048379426608`.
- `/tmp/plg05-core-first.log` and `/tmp/plg05-core-types.log`: build failure for missing `writeFile` import; corrected explicitly, no runtime success claimed.
- `/tmp/plg05-argv-tests.log`: 192 PASS/two FAIL. Real npm's manager-owned script allow-list was missing from the fixture; `/tmp/plg05-npm-reproduction.log` reproduces zero generated extensions. The second failure has an empty CLI stderr rather than the expected invalid-settings diagnostic; no native/toolchain cause is inferred from that truncated assertion.
- `/tmp/plg05-argv-reproduction.log`: identical six-file frozen campaign, 193 PASS/one FAIL. The npm fixture failure reproduces; the CLI settings incident does not. Both original outcomes are retained, with no speculative product correction, retries or weakened settings assertion.
- Final owning command: six complete files/194 PASS in `/tmp/plg05-argv-final.log`; workspace/parity types PASS in `/tmp/plg05-argv-final-types.log`. The real CLI/HTTP fixtures now assert absence of forced script suppression and the approved peer argv instead of the superseded restriction. Docs/diff and independent status/surface inventory checks PASS.

```bash
make test TEST_ARGS='packages/core/src/plugins/plugin-service.test.ts packages/core/src/plugins/package-command.test.ts packages/core/src/plugins/npm-source-override.test.ts packages/cli/src/cli/package-command.test.ts packages/server/src/api/npm-settings-http.test.ts packages/cli/src/cli/typescript-extensions-process.test.ts'
make typecheck
```

There is no real pnpm/Bun execution credit yet: manager-created links, installed dependencies and host namespace identity still need dedicated real-process evidence. No new browser, installed-parity or whole-platform campaign is claimed. **Audit: IN PROGRESS — 14/56 closed (25.0%), 42 open (25 PARTIAL, five ABSENT, 12 TO BE DEFINED).**

## 35. PLG-05 — Real Manager Dependencies, Host Identity and Closure

**2026-11-24 — PLG-05: DONE for the three approved native policies.** The §34 argv/script work is now supplemented by real npm 12.1.0, pnpm 10.23.0 and Bun 1.3.3. Test-only tools are pinned in `.docker/Dockerfile.test`; production continues to use the operator-selected available executable.

### Native layout correction and evidence boundaries

A real pnpm install exposed a symbolic package root rejected by existing native admission. Core now requests pnpm's hoisted layout and copy import method; Bun uses its documented copyfile backend rather than shared cache hardlinks. Package/resource no-follow, single-link, path, trust and size/count checks are unchanged. This is native storage adaptation, not Pi layout/ABI compatibility. Explicit version checks additionally exposed Bun's utility contract: use `pm view` instead of bare `view`, and run it from the validated owned installation project because Bun requires a project manifest. Do not fabricate a workspace manifest or run metadata utilities from the plugin's resource directory.

The fixtures use synthetic HOME/configuration, a loopback registry with actual packed tarballs and disposable Git repositories. Only fixed synthetic admitted Git URLs are translated to local bare repositories; no live GitHub/TLS/account proof is claimed. Fake peer/dev metadata remains available because managers may resolve omitted dependencies for lock graphs. Installation absence, not zero metadata traffic, is the contract. There is no new script authorization bypass: dependency scripts still obey manager allow-lists, and recognized Git installs stay production-only.

### Requirement-to-evidence closure map

| Explicit requirement | Concrete executed evidence |
|---|---|
| Selected-manager script policy, not forced suppression | §34 removes imposed argv/environment blocking and actually builds npm dependency resources with a synthetic operator allow-list. §35 builds a Git package through each real manager's root postinstall; no application-level bypass of npm/pnpm/Bun authorization is added |
| npm/pnpm/Bun and wrapper adaptation | §34 complete literal-argv matrix covers direct names, `.cmd`/`.exe`, final-`--` and inferred wrappers, opaque fallback, ambiguity refusal and fresh trust. §35 invokes all three actual binaries through the production bounded runner, without the temporary diagnostic wrapper; actual registry/Git version checks return up-to-date, including Bun's manifest-bound `pm view` |
| Prebuilt versus build-needed resources | Each manager installs a prebuilt registry package and a Git package containing no executable entry until its postinstall compiles one. Both produce selected native command effects |
| Ordinary dependency installation and native host identity | Both source kinds import a real `ordinary-dependency` tarball. Independent emitted-Core processes assert the returned class is exactly their public `ExtensionRegistry`, not a matching name or another Core copy; the synthetic throwing Core peer is absent before alias registration |
| Omitted host peers and production-only Git dependencies | A normal Node resolver cannot find an installed `@ai-harness/core/package.json` from the plugin; the declared Git dev-only package is absent on disk. Available fake metadata avoids confusing lock-graph resolution with installation |
| Actual host effect | Each manager's saved Git build is consumed by a real emitted CLI offline print process, yielding exactly `GIT_BUILD:ORDINARY_DEPENDENCY`; mock provider, no user credentials. Actual standalone CLI and HTTP settings regressions remain separately covered by the six-file group |
| Script failure/cancellation and retained files/state | Each real manager executes a deliberately failing root build, then a deliberately waiting build aborted only after its start marker. Saved state bytes remain unchanged, and fresh emitted-Core processes still execute the previous command/dependency/host identity after each failure. A subsequent successful update recovers normally; no staging/backup/lock debris remains |
| Passive reads and existing source/security boundaries | Registry request counters do not change during catalogue reads. Complete existing Core/CLI/HTTP owner files retain trust/revocation, literal environment filtering, source/host/path, link/bounds, offline, selected generation and lifecycle checks. No quota, timeout or settings assertion is weakened |

Scripts remain privileged. External script markers/effects cannot be undone by state/files rollback, as §34 explicitly proves. Ordinary dependencies and Node caches are not a whole-system transaction. No new browser, genuinely installed Core/CLI distribution, every-manager-version/OS or whole-plugin-parity certificate follows.

### Attempts and final qualification

- `/tmp/plg05-managers-red.log` and identical frozen `/tmp/plg05-managers-reproduction.log`: each three FAIL/26 unselected on `ai-harness:test-latest-run-1795503175787654516`. pnpm reaches unsafe-root rejection; Bun's omitted-peer metadata query hits a deliberately missing fixture response; the source-loader probe cannot resolve the public Core root in Vitest.
- `/tmp/plg05-managers-diagnostic.log`: three FAIL with a temporary synthetic-only stderr wrapper. It confirms the Bun metadata query; no product diagnostic/output policy is relaxed. The wrapper is removed from final code.
- `/tmp/plg05-managers-layout.log`: native layout correction admits all three managers and their independent emitted-Core identity probes pass, while redundant source-loader probes under Vitest still report missing Core imports. The new scenario now consistently exercises native imports in real emitted Node processes, not the Vitest module environment. No production alias workaround is introduced.
- `/tmp/plg05-managers-native.log`: three PASS/26 unselected before removing the diagnostic wrapper and strengthening per-failure/recovery assertions; intermediate only.
- `/tmp/plg05-closure-tests.log`: first complete owning campaign, **196 PASS/one FAIL**. Existing CLI case `project string over global` receives empty stderr rather than the expected invalid-settings diagnostic. Its assertion does not establish a native/toolchain cause. Product and test inputs are then frozen.
- `/tmp/plg05-closure-reproduction.log`: **same frozen image, command, CI setting and unchanged inputs: six complete files/197 PASS**, exit zero; the original CLI incident is not reproduced. No speculative product fix, changed assertion, in-case retry, deadline relaxation or historical-failure conversion is made. This receipt predates the added metadata-check assertions below.
- `/tmp/plg05-view-red.log` and identical frozen `/tmp/plg05-view-reproduction.log`: each two PASS/one FAIL/26 unselected; Bun rejects bare `view`. The first `pm view` adaptation still fails from the manifest-less data directory: `/tmp/plg05-qualified-tests.log` retains 196 PASS/one FAIL, `/tmp/plg05-view-cwd-reproduction.log` repeats that selected-manager failure. `/tmp/plg05-view-shape.log` retains its failed diagnostic selector, while the controlled Docker loopback probes `/tmp/plg05-bun-view-isolation.log` and `/tmp/plg05-bun-view-project.log` independently distinguish absence/presence of a project manifest. No production output redaction is relaxed; temporary diagnostic logging is removed.
- Final complete ownership receipt `/tmp/plg05-final-owning.log`: **six files/197 PASS**, exit zero; `/tmp/plg05-final-types.log`: **workspace/parity types PASS**. They include the corrected Bun utility namespace/cwd and all metadata assertions. Earlier passing selections do not replace this final gate. Docs/diff and independent 56-ID/status/surface inventory checks PASS.

Executed owning workflow and unchanged frozen-image reprise:

```bash
make test TEST_ARGS='packages/core/src/plugins/plugin-service.test.ts packages/core/src/plugins/package-command.test.ts packages/core/src/plugins/npm-source-override.test.ts packages/cli/src/cli/package-command.test.ts packages/server/src/api/npm-settings-http.test.ts packages/cli/src/cli/typescript-extensions-process.test.ts'
make typecheck
docker run --rm -e CI=true ai-harness:test-latest-run-1795503926470249014 npm test -- packages/core/src/plugins/plugin-service.test.ts packages/core/src/plugins/package-command.test.ts packages/core/src/plugins/npm-source-override.test.ts packages/cli/src/cli/package-command.test.ts packages/server/src/api/npm-settings-http.test.ts packages/cli/src/cli/typescript-extensions-process.test.ts
```

All explicit PLG-05 requirements above have actual artifacts. **Audit: IN PROGRESS — 15/56 closed (26.8%), 41 open (24 PARTIAL, five ABSENT, 12 TO BE DEFINED).**

## 36. PLG-06 — Reversible Native Activation and Honest Reload Hints

**2026-11-24 — PLG-06: DONE.** User explicitly retained both native policies after comparing Pi Web: preserve filters rather than replace them with empty lists, and permit safe untrusted-project deactivation while refusing activation. No trust grant or foreign storage adapter is introduced.

### Existing coverage, missing proof and correction

Existing Core coverage already checked one-write groups, a global prompt filter, persistence failure and partial trust outcomes. HTTP and browser scenarios already exercised native executable generations. The missing evidence was complete filter restoration across scopes/individual/group cycles, cleanup when untrusted package files are unavailable, and a truthful reload hint when an empty project package masks executable global code.

The latter exposed two real defects. Core used only the toggled record's extension count, overlooking code from the same identity in another scope. It now derives executable identities from the passive initial catalogue; safe untrusted-project cleanup remains conservative without reopening its package. Web individual toggles previously discarded reload advice; they now use the existing bounded batch endpoint with one entry, retaining optimistic feedback and canonical outcome reconciliation. The old single-action HTTP API remains available and tested. No source, filter, trust, quota or executable-generation policy is weakened.

### Requirement-to-evidence map

| Requirement | Actual evidence |
|---|---|
| Preserve every filter in both scopes | Existing Core group case now checks exact extension/skill/prompt/theme arrays for global/project records after group and individual disable/enable, rejected write, mixed partial outcomes and a separately loaded service. Persistence failure preserves original state bytes and enabled states; accepted groups retain one-write behavior |
| Actual CLI rather than helper-only filtering | Real emitted `package configure`, `disable` and `enable` subprocesses cycle both scopes with all four filters; JSON retains exact filters and intended enablement. Their package import/factory marker stays empty before explicit host reload |
| Safe untrusted cleanup and failed activation | Real authenticated HTTP scenario moves the project package directory aside after trust revocation. Group disable succeeds and preserves filters; a mixed global-disable/project-enable/missing-key request reports changed/refused/not-found independently. No package-manager subprocess is added. Restored files/trust permit ordinary recovery |
| API effects and reload distinction | Existing real HTTP commands prove SCOPE_2 persists after catalogue disable until reload, then disappears; group restoration returns SCOPE_2. Both scope filters survive those operations and later package failure-isolation checks. Legacy single-action project disable/enable remains exercised |
| Empty project mask and reload hint | Core rejects the old false-negative hint for disabling/re-enabling a zero-extension project record with an executable global peer. Real browser `scope-mask` disables the filtered project through its group control, admits global output/widget only after reload, then individually re-enables the empty project and withdraws global code after reload. Pending advice is visible before commit and clears after successful reload |
| Real global group cycle, filters and durable history | Separate bounded `bulk-global` journey disables a filtered global package, keeps its admitted widget before reload, verifies withdrawal, re-admits its factory on group enable and retires it again. Catalogue replies retain both scopes' exact filters. Actual hooks, continuation/message counts, inert script-shaped output/widgets and cold history remain checked |
| Distinct browser trust/control evidence | Existing intercepted Settings cases separately verify untrusted cleanup/refused enable, global administration availability, deferred individual feedback and mixed status presentation. These are UI-contract receipts, not mislabelled real untrusted-server journeys; the real trust boundary is independently covered by HTTP above |

### Attempts, identical reprises and bounded browser qualification

- `/tmp/plg06-target.log`: initial strengthened Core/HTTP selectors two PASS/58 unselected before adding the empty-mask assertion.
- `/tmp/plg06-reload-red.log` and frozen `/tmp/plg06-reload-reproduction.log`: each Core one FAIL/HTTP one PASS/58 unselected. `/tmp/plg06-browser-red.log` and frozen `/tmp/plg06-browser-reproduction.log`: each one Chromium FAIL, missing individual reload notice. Frozen image: `ai-harness:test-latest-run-1795506873750426083`. Original browser artifacts are archived at `/tmp/plg06-browser-red-artifacts.tgz`.
- `/tmp/plg06-target-fixed.log`: two PASS. `/tmp/plg06-browser-fixed.log` and frozen `/tmp/plg06-browser-intermediate-reproduction.log`: each two FAIL/one PASS because the intermediate single/batch adaptation removed optimistic checkbox feedback. Restore the existing feedback; do not weaken checkbox/deferred-response assertions. Artifacts remain in `/tmp/plg06-browser-intermediate-artifacts.tgz` and the separate reprise output.
- `/tmp/plg06-final-browser.log` ends without a complete result; preserved as `/tmp/plg06-browser-incomplete.log`, not counted as passing.
- `/tmp/plg06-qualified-browser.log` and its frozen full-command reprise `/tmp/plg06-qualified-reproduction.log`: each five PASS/two FAIL. The expanded scope journey hits HTTP429; the Settings case's old single-status locator becomes ambiguous now that reload advice is correctly present. Narrow only the selection-status locator and separately assert the pending advice. Preserve failed artifacts at `/tmp/plg06-qualified-failed-artifacts.tgz`.
- `/tmp/plg06-browser-bounded.log` and frozen `/tmp/plg06-bounded-reproduction.log`: each six PASS/one HTTP429 FAIL after reducing duplicate runs. `/tmp/plg06-browser-reserved.log` retains six PASS/one HTTP429 FAIL after reserving a near-fresh window. Reservation alone does not make an overlong case fit. No 429 is retried and no passing receipt is inferred from these attempts.
- Final browser correction separates project masking from global batch lifecycle into bounded cases. The existing budget fixture accepts a per-file before-case protected-read reservation (default remains 200; this file requests 290 of the unchanged server maximum 300). Existing 70-second fixture and request/assertion deadlines remain unchanged; anonymous auth quota still has its separate reservation. There is no in-case quota wait/retry or limiter weakening.
- `/tmp/plg06-browser-split.log`: **eight Chromium PASS, zero retries**, exit zero. This covers five real native package cases and three separate intercepted Settings cases. `/tmp/plg06-final-tests.log`: **four complete owning files/133 PASS**, exit zero. `/tmp/plg06-qualified-types.log`: **workspace/parity types PASS**. Docs/diff and independent status/surface inventory checks PASS. Product Core/Web and owning unit inputs remain unchanged from the passing unit receipt; only focused browser cases/admission evolved afterward.

Executed Docker workflows:

```bash
make test TEST_ARGS='packages/core/src/plugins/plugin-service.test.ts packages/server/src/api/npm-settings-http.test.ts packages/server/src/web-server.test.ts packages/cli/src/cli/package-command.test.ts'
make typecheck
make test-e2e E2E_ARGS='e2e/extension-execution-live.spec.ts e2e/settings.spec.ts -g "native package Settings|gère les plugins npm/git/path|refuse indépendamment une activation groupée projet|verrouille les packages projet non approuvés" --retries=0'
```

All explicit PLG-06 requirements above have concrete evidence. This does not reopen approved PLG-04 selection, change PLG-09 batch-update semantics, certify every installed/OS/source combination or turn catalogue mutations into executable reload. **Audit: IN PROGRESS — 16/56 closed (28.6%), 40 open (23 PARTIAL, five ABSENT, 12 TO BE DEFINED).**

## 37. PLG-09 — Independent Update Outcomes, Pins and Cancellation

**2026-11-24 — PLG-09: DONE.** User approved per-package atomicity, continuation after individual failures, and exact npm exclusion from update-all with explicit reinstall retained. Git must reconcile its configured ref without implicit unpinning. Pinned Pi groups npm work by scope and schedules concurrent operations: a rejected worker does not guarantee cancellation of siblings or global rollback. Pi Web delegates to that owner. AiHarness retains sequential native publication and adds truthful per-target outcomes, not foreign scheduling/storage compatibility. Cancellation stops new work, attempts to interrupt the active operation and preserves published successes. External script effects cannot be rolled back.

### Existing coverage and correction

Existing Core/CLI/HTTP owners cover staging, state-write rejection, managed removal, real npm/pnpm/Bun failed/cancelled builds and executable generations. The uncovered behavior was mixed update-all continuation, truthful output/exit status, pin skips, cancellation after an earlier commit and trust refreshed between targets. The old loop threw on its first error. Core now returns operation-only `PluginCatalog.updateBatch: {outcomes, cancelled}`, with `updated`, `skipped`, `failed`, `cancelled` and `not-attempted` states. Only fixed public codes appear, not arbitrary manager output. Invalid shared executable/source policy still rejects before work. Later targets re-enter fresh trust admission rather than inherit the initial catalogue snapshot as an override.

Real HTTP evidence also reproduced missing cancellation after a fully received body: `request.aborted` alone misses a later disconnect. The route now listens for response close before completion and disposes both listeners. Real emitted CLI reproduced default parent termination without an orderly batch report; batch-scoped SIGINT/SIGTERM now reach the bounded runner and emit the available report before exits130/143. This does not promise new signal handling for every other standalone command.

### Requirement-to-evidence map

| Requirement | Concrete evidence |
|---|---|
| Atomicity and independent continuation | Core publishes A2, retains failed B1, continues disabled C2 with all four filters intact and skips the npm pin. Existing failed publication/build cases remain in complete owners; completed/cancelled operations retain no staging/backup/lock debris |
| Truthful boundary outcomes | Actual emitted CLI JSON/text reports updated/failed/updated/skipped, exits1 for partial failure and lists versions2/1/2/1.2.3. A subsequent successful batch recovers B. Real authenticated HTTP returns200 with the explicit partial report, not blanket success |
| Cancellation preserves commits and stops later work | Core abort preserves A3, retains B2/C2 and marks active/later targets cancelled/not attempted. Actual CLI SIGINT and SIGTERM independently verify the same boundary with exit130/143. HTTP disconnect during B preserves A3/B1/C2 and cleans staging/locks; C3 is never launched |
| Exact npm pins and explicit reinstall | Core uses `v1.2.3`; CLI/HTTP use canonical `1.2.3`. Batches skip both, while explicit Core/CLI targets reinstall the configured pin. Runtime exact-pin detection and batch exclusion share one bounded pattern |
| Configured Git refs | Existing disposable shallow Git/revision case now also calls update-all on the full configured commit and verifies the same stored revision. Branch/tag/older-commit/SHA256 cases execute in the complete file; no implicit unpin or host/protocol expansion |
| Fresh project trust | Core revokes saved trust during A's authorized installation; B is refused with `PROJECT_TRUST_REQUIRED` and no manager invocation instead of inheriting the initial trusted flag |
| Local-file preservation | Existing local inventory/trust scenario snapshots manifest/extension bytes and checks them after project unregister and final global unregister. Local source bytes are not managed-installation cleanup targets |
| Passive reads and confidentiality | Core fresh/passive catalogue, durable state and a separately loaded service omit the operation transcript. Private fake-manager output never enters the public report. CLI subsequent list also omits `updateBatch` |
| Actual admitted code versus metadata | Real HTTP commands remain1 when A/C installed metadata becomes2. Explicit reload admits A2/C2 while failed B stays1. After interrupted update, A's installation is3 but loaded command remains2 until reload admits3 |
| Separate browser boundaries | New intercepted Settings case verifies partial rows, pinned skip, retained failed update offer, reload advice and cancelled/not-attempted display. Existing intercepted package journey remains green. Separate real native `update-remove` journey proves actual Server/CLI replacement/withdrawal/history; it is not a real browser partial-batch journey |

### Attempts, reprises and final qualification

- `/tmp/plg09-batch-red.log` and `/tmp/plg09-batch-reproduction.log`: original mixed Core selector fails on the stop-first loop before implementation.
- `/tmp/plg09-hosts-first.log` and frozen `/tmp/plg09-hosts-reproduction.log`: each two PASS/one HTTP cancellation FAIL/90 unselected. Corrected `/tmp/plg09-hosts-fixed.log`: four PASS/90 unselected, including fresh trust.
- `/tmp/plg09-cli-cancel-red.log` and frozen `/tmp/plg09-cli-cancel-reproduction.log`: each one SIGINT FAIL/30 unselected before handlers. Final CLI scenario checks both SIGINT and SIGTERM and durable versions.
- `/tmp/plg09-browser-first.log` and frozen `/tmp/plg09-browser-reproduction.log`: each two PASS/one new intercepted-case FAIL. Fixture returned an array for `/plugins/check`, whose real contract is `{updates: [...]}`. Correct only the fixture envelope, preserving assertions. Original artifacts remain in `/tmp/plg09-browser-first-artifacts.tgz` and `/tmp/plg09-browser-repro-results`; frozen image `plg09-browser-frozen` remains separate.
- `/tmp/plg09-final-tests.log`: eight files265 PASS/one argv-admission assertion FAIL. Frozen selector `/tmp/plg09-argv-reproduction.log` reproduces that stale expectation: PLG-05's manager classification was missing from expected objects. Update only both exact expectations (npm/opaque wrapper), not production admission. `/tmp/plg09-qualified-tests.log` then records nine files266 PASS; later local-byte/v-pin strengthening is qualified separately below.
- Final `/tmp/plg09-final-owning.log`: **nine complete owning files/266 PASS**. `/tmp/plg09-final-types.log`: **workspace/parity types PASS**. Final `/tmp/plg09-final-browser.log`: **three Chromium PASS/zero retries** (two intercepted Settings, one real native lifecycle case). These final receipts qualify this lot, not earlier passes or failed attempts. No quota, existing request/assertion deadline or retry policy was weakened. Product/test SHA256 inputs match the passing unit image (`/tmp/plg09-source-host.log`, `/tmp/plg09-source-image.log`). Docs/diff and independent criterion/status/surface inventory PASS (`/tmp/plg09-docs.log`, `/tmp/plg09-inventory.log`). Checker preparation attempts remain in `/tmp/plg09-inventory-attempts.log`: host Python commands were unavailable, then the Docker report destination was corrected to `/tmp` because the test image omits docs; the unchanged static checker passes in Docker.

Executed Docker workflows:

```bash
make test TEST_ARGS='packages/core/src/plugins/plugin-service.test.ts packages/core/src/plugins/package-command.test.ts packages/core/src/plugins/npm-source-override.test.ts packages/core/src/plugins/npm-argv-admission.test.ts packages/cli/src/cli/package-command.test.ts packages/server/src/api/npm-settings-http.test.ts packages/server/src/web-server.test.ts packages/web/src/services/api.test.ts packages/web/src/components/settings-locale.test.ts'
make typecheck
make test-e2e E2E_ARGS='e2e/settings.spec.ts e2e/extension-execution-live.spec.ts -g "présente les résultats partiels des mises à jour|gère les plugins npm/git/path|native package Settings update-remove" --retries=0'
```

All explicit PLG-09 requirements have concrete evidence. This is bounded native completion, not Pi scheduling/CLI/store compatibility, universal source/manager/OS qualification, a new installed-consumer campaign, global rollback or executable hot reload. PLG-10/PLG-11 and broader EXT-02 remain separate. **Audit: IN PROGRESS — 17/56 closed (30.4%), 39 open (22 PARTIAL, five ABSENT, 12 TO BE DEFINED).**

## 38. PLG-10 / EXT-01 — Approved Native Executable Terminal Components

**2026-11-24 — policy-only checkpoint; EXT-01/EXT-02/PLG-10 remain PARTIAL.** User chooses executable terminal components with Web headless adaptation and explicitly does not seek to import Pi components. The recommendation to stop at composite declarative terminal forms is not accepted. Existing dialogs/forms remain supported; they are not the ceiling of the approved future capability.

### Pinned comparison and consequence

| Owner | Inspected behavior | Native consequence |
|---|---|---|
| Pi `packages/coding-agent/src/core/extensions/types.ts`, `ExtensionUIContext.custom` | Focused factory receives TUI/theme/keybindings/completion callback and returns a component with optional disposal | Supply an executable native component lifecycle, not just a JSON form or plain-text callback. Native method/type names and callback contracts remain to be designed; no Pi imports required |
| Pi Web `lib/custom-ui-terminal.ts`, `lib/rpc-manager.ts` custom UI helpers | Server creates a headless TUI, invokes component rendering, emits line snapshots, forwards input to `handleInput`, and invokes disposal on close. Headless terminal defaults and overlay width limits belong to Pi Web, not automatically to AiHarness | Adapt the native terminal component on the server for browser presentation/input. Headless adaptation is not permission to run plugin JavaScript, React, HTML or DOM in the browser; frame/input DTOs must remain host-owned |
| AiHarness Core `extensions/extension-registry.ts`, `ExtensionUIComponent`; CLI `tui/terminal-interactions.ts`; native host map | Existing executable `registerUI.render(context)` returns plain text without a custom focused component lifecycle. Terminal interactions support confirm/select/input/editor; custom forms cancel. Web supports bounded declarative interactions | The missing effect is an interactive executable component with render/input/completion/disposal authority and native host adapters. Relabelling existing plain text or adding forms alone cannot fulfill this decision |

### Next bounded implementation sequence

1. Define native component factory, render/input/invalidation/completion/disposal contracts and extension/operation ownership. Preserve fresh trust, passive inventory and privileged-Node caveats; do not claim in-process callbacks are hard-sandboxed or preemptible.
2. Implement one shared lifecycle plus regular/fullscreen terminal adapters. Verify focus, draft preservation, resizing, updates, stop/reload/unload, failed factories/render/input and stale callbacks, with actual PTYs rather than helper-only evidence.
3. Add Server headless adaptation and Web inert frame/input presentation, with authenticated operation-bound input, reconnect, cancellation and stale-response refusal. Verify HTTP and real browser effects separately; no browser plugin execution.
4. Reconcile the remaining PLG-10 tools/provider/context/session/continuation evidence without duplicating prior coverage. Close only requirements actually proved, not all renderer or host combinations by inference.

Numeric frame/input/queue limits, rendering/style semantics, focus concurrency and exact API/transport shape are not approved by this policy-only checkpoint; resolve them from owning constraints and surface product/security tradeoffs before policy changes. Existing native support tables continue to describe implemented behavior until the corresponding lot passes.

Validation for this decision-only lot: `make lint-docs`, `git diff --check` and independent criterion/status/surface inventory PASS. No source, tests, transport or runtime behavior changed; no new runtime pass is claimed. **Audit: IN PROGRESS — 17/56 closed (30.4%), 39 open (22 PARTIAL, five ABSENT, 12 TO BE DEFINED).**

## 39. PLG-10 / EXT-01 — Explicit Native Component Core Lifecycle

**2026-11-24 — bounded implementation lot; EXT-01/EXT-02/PLG-10 remain PARTIAL.** Implements the shared executable lifecycle approved in §38, not a renderer or Pi adapter. Existing terminal dialog coverage only verified confirm/select/input/editor; existing text `registerUI` had no interactive custom component lifecycle. The specific new gap is explicit native creation, rendering, input, invalidation, result/cleanup ownership and suppression of late callbacks. No new frame-size/style/key/transport policy is chosen in this lot.

### Implemented primitive and evidence

| Requirement | Implementation and actual evidence |
|---|---|
| Explicit native executable component | Public-root `TerminalComponentSession<T>` and component/context/frame/result types in Core `extensions/terminal-component.ts`, re-exported by `extensions/index.ts`. Factory may be asynchronous; render/input/disposal are synchronous. No Pi TUI/theme/keybinding alias, module discovery or automatic runtime-context capability |
| Rendering/input/resize/invalidation | Host explicitly pulls frames and schedules invalidation. Dedicated tests execute component state changes, native text input and resized dimensions. Frames and size are detached/frozen; a saved frame is unaffected by later state changes. Input remains consumed when its callback completes/fails, preventing host editor fallthrough |
| Unique result and cleanup | Completion returns typed value once; close/owner/operation abort settle cancelled; failures produce only fixed `TERMINAL_COMPONENT_FAILED`. Tests assert single disposal, ignored duplicate close/completion, disposal exceptions and no arbitrary exception text |
| Async factory withdrawal | `ready` resolves on mount or settlement, without waiting forever for an ignored abort. Tests hold a factory across abort and verify late component disposal without render/notification; late rejection cannot overwrite cancellation. An already-aborted owner never starts the factory |
| Stale authority and reentrancy | Context is frozen and its signal aborts on settlement. Retained completion/invalidation and later render/input/resize cannot publish after retirement. Host policy references are captured. Inline host render notifications cannot recursively enter the component, and a reentrant dirty mark remains visible for host scheduling |
| Real emitted root/declarations | Existing `sdk/public-consumer.test.ts` now runs the new lifecycle through copied emitted Core outside the checkout with actual package-root resolution, checking native result/disposal/withdrawal. Existing real declaration compilation admits positive native calls and rejects frame mutation, foreign key-object input, wrong result types and a Pi theme shortcut. This is not a pack/install/PATH or renderer receipt |
| Existing behavior retained | Complete `extension-registry.test.ts`, emitted public-consumer owner and CLI `tui/terminal-interactions.test.ts` pass alongside the new lifecycle owner. No CLI/Server/Web source or wire contract changed |

### Validation and remaining host work

- `/tmp/plg10-core-first.log`: four complete owners34 PASS. Final `/tmp/plg10-core-final.log`: four complete owners/**35 PASS**, including12 new dedicated lifecycle cases and extended existing public runtime/declaration scenarios. `/tmp/plg10-core-types.log`: workspace/parity typechecks PASS. No failed/interrupted runtime campaign is replaced with a pass.
- `make lint-docs`, `git diff --check` and independent criterion/status/surface inventory PASS. Product/test inputs match the qualified Docker image; documentation changes afterward do not change those source inputs.

```bash
make test TEST_ARGS='packages/core/src/extensions/terminal-component.test.ts packages/core/src/extensions/extension-registry.test.ts packages/core/src/sdk/public-consumer.test.ts packages/cli/src/tui/terminal-interactions.test.ts'
make typecheck
```

The caller currently owns authorization and must combine extension/operation lifetimes; actual registry unload binding is not proved by an arbitrary supplied signal. Raw frame/input admission, redaction, quotas, styles, focus, host scheduling/backpressure, resize, reconnect, stale wire input and terminal/headless adapters remain subsequent work. The primitive performs no I/O and is not a sandbox or preemption mechanism: privileged callbacks may continue external work after withdrawal. No terminal/HTTP/browser support or full PLG-10 closure follows from the root export. **Audit: IN PROGRESS — 17/56 closed (30.4%), 39 open (22 PARTIAL, five ABSENT, 12 TO BE DEFINED).**

## 40. PLG-10 — Native Command/Tool Ownership and Web Admission Decision

**2026-11-24 — EXT-01/EXT-02/PLG-10 remain PARTIAL.** User requests continuation until closure. This lot completes the clear Core ownership step; a newly established host-policy difference below needs arbitration before Web scope changes. No renderer or full criterion closure is inferred.

### Delivered owner binding and actual evidence

Core exports `TerminalComponentRequester`/`TerminalComponentRequestOptions` and declares optional `ExtensionRuntimeContext.requestTerminalComponent`. Host code still explicitly supplies the adapter. Registry-registered commands/tools capture exact extension generation and per-invocation lifetime, combining tool/caller signals. Unload aborts before arbitrary cleanup; successful or throwing invocation settlement retires outstanding work. Retained requesters refuse before host/factory invocation, even after same-ID replacement. Tool execution preserves the original host requester rather than accepting a hook-supplied replacement. Absent hosts remain absent, including synchronous legacy command return behavior.

Existing registry/dialog tests covered removal and declarative interactions, but not executable component work attached to a real registered command/tool. New `extensions/terminal-component-ownership.test.ts` supplies the actual Core lifecycle as an explicit host and verifies seven cases: command/tool unload and same-ID replacement; normal/throwing fire-and-forget settlement; independent owner withdrawal; caller/tool abort and host requester preservation; and absent-host behavior. Existing `sdk/public-consumer.test.ts` additionally runs registered command/unload/late-request refusal through copied emitted Core outside the checkout. Its actual declaration compiler accepts the native optional requester and rejects missing display metadata/HTML-returning factories. This is not a newly packed/installed consumer, terminal, HTTP or browser receipt.

Runtime receipts: `/tmp/plg10-ownership-first.log` six complete files57 PASS; final `/tmp/plg10-ownership-final.log` six complete files/**58 PASS** after independent-owner and public-consumer strengthening. `/tmp/plg10-ownership-types.log`: workspace/parity types PASS. Docs/diff and independent inventory PASS. Product/test hashes match the passing image. No failed/interrupted runtime receipt is replaced or hidden.

```bash
make test TEST_ARGS='packages/core/src/extensions/terminal-component-ownership.test.ts packages/core/src/extensions/terminal-component.test.ts packages/core/src/extensions/extension-registry.test.ts packages/core/src/extensions/execution-hooks.test.ts packages/core/src/sdk/public-consumer.test.ts packages/cli/src/tui/terminal-interactions.test.ts'
make typecheck
```

### Web idle-command admission — proposal, not approval

| Point | Pinned Pi / Pi Web | Current AiHarness | Consequence and recommendation |
|---|---|---|---|
| Component opened by a command while the session is idle | Pi custom UI is a focused component operation. Pi Web `lib/rpc-manager.ts:requestExtensionCustomUi` checks session aliveness/its UI abort signal, not existence of an active model run; its headless renderer forwards input and resolves the component | Core `agent/runtime.ts:createExtensionInteractionRequester` captures an active run or returns cancellation. Server `api/agent-routes.ts` captures that requester before command execution; existing route contexts therefore do not provide idle-run interaction authority | **A, recommended:** add a session/command-owned UI operation independent of model execution, with fresh authorization/trust, owner withdrawal, cancellation and no fabricated model run/LLM request. **B:** retain active-run-only Web admission, explicitly leaving idle command UI unsupported. The former broadens the existing host admission policy; executable component approval alone does not silently decide this |

No option is accepted here. Do not implement A or classify B as an accepted gap without user decision. Other required work remains hook-context owner binding, bounded terminal/headless frame/input adapters, focus/scheduling/resize, actual PTY/HTTP/browser effects and reconciliation of the remaining PLG-10 functional map. No shipped host yet supplies the optional requester. **Audit: IN PROGRESS — 17/56 closed (30.4%), 39 open (22 PARTIAL, five ABSENT, 12 TO BE DEFINED).**

## 41. PLG-10 — Executable Terminal Hosts and Approved Idle Web Operations

**2026-11-24 — PLG-10/EXT-01/EXT-02 remain PARTIAL.** User explicitly validates §40 option A after checking that idle-command UI is functionally like Pi Web. Future Web component operations may belong to a command/session independently of model execution, retaining authentication/trust/lifetime controls; no fabricated model run or LLM request is authorized or required. This policy is now approved, but its Server/Web implementation is not claimed by this terminal lot.

### Delivered terminal capability

CLI `tui/terminal-interactions.ts` supplies `requestTerminalComponent` through real-TTY command/tool contexts and the existing shared FIFO. Components suspend the same conversation draft and never dispatch input into the conversation editor. Queue admission precedes factory execution. Existing16-entry/128,000-byte-per-dialog/512,000-byte-aggregate limits remain shared with dialogs; component redacted output uses the existing16,384-UTF8-byte single-string limit, not an additional parallel capacity pool. Frames preserve the existing terminal filter's SGR subset, strip OSC/CSI controls and reset style before host chrome. Oversized frames fail whole with a fixed component failure. Dirty renders and immediate-callback invalidations coalesce; terminal resize reaches the current component. Ordinary keys stay with the head component, Escape cancels it, Ctrl+C/Ctrl+D retain host interruption/exit, and paste is control-filtered native bracketed-paste data, not host commands.

Before exposing the capability, registry context-bearing hooks gained the same owner/invocation retirement plus hook unsubscribe and explicit host signal. Returned context patches restore the original host requester so a just-retired per-hook closure cannot poison later hooks/tools. Frozen event views remain frozen. New focused cases verify unsubscribe without unload, sequential hooks/context patches and actionable-hook signal retirement. No Pi component import/theme/keybinding alias, inline-image/OSC permission, arbitrary browser code or hard Node sandbox is introduced.

### Distinct actual evidence

| Boundary | Evidence |
|---|---|
| Local adapter unit | Existing `tui/terminal-interactions.test.ts` now additionally checks mixed dialog/component FIFO, exact values, framed paste, redaction/SGR/OSC filtering, style reset, resize, stale generation, shared queue/frame bounds, caller/operation abort and fixed failures |
| Core ownership | `extensions/terminal-component-ownership.test.ts` now10 cases; shared lifecycle12 cases and complete registry/execution-hook owners remain green. Hooks cannot preserve live component authority after unsubscribe or explicit host abort |
| Actual emitted CLI | Existing regular/fullscreen PTY fixture loads the real extension and executes six component paths per host: command, Escape, Stop, paste, direct tool and physical model tool. It checks exact results,100-column resize, no paste dispatch, six disposal records and restored model-tool conversation draft after final model completion, alongside all prior declarative dialog paths |
| Genuine installed consumer | Existing packed/outside-checkout/PATH-bin regular/fullscreen cases run that same strengthened fixture. Final two installed PTYs PASS;408 unrelated cases remain unselected. These are separately qualified, not inferred from emitted checkout execution |
| Public API and legacy command controls | Existing copied emitted public runtime/declaration consumer, complete CLI command-handler owner and prior terminal dialogs remain green. Server/Web/print/JSON/RPC source does not gain a terminal adapter from this lot |

### Attempts and final qualification

- `/tmp/plg10-terminal-first.log` and `/tmp/plg10-terminal-build-reproduction.log`: same Docker source build fails because CLI `CommandContext` lacked the new field. Add the field and forward the native requester through the existing command context bridge; do not bypass typing or source-loader admission. Corrected `/tmp/plg10-terminal-runtime-first.log`: four files31 PASS.
- `/tmp/plg10-terminal-final.log`: six files128 PASS, types PASS and initial two installed paths PASS. Later hook-withdrawal strengthening is qualified separately below, not credited from that earlier source state.
- `/tmp/plg10-terminal-qualified.log` and `/tmp/plg10-hook-build-reproduction.log`: same Core compiler rejection because an optional hook `context` patch was treated as definitely defined. Preserve absent patches and narrow only defined contexts before restoring host authority. No test or policy weakening.
- Final `/tmp/plg10-terminal-final-owning.log`: **eight complete files161 PASS**; `/tmp/plg10-terminal-final-types.log`: **workspace/parity types PASS**; `/tmp/plg10-terminal-final-installed.log`: **two genuinely installed PTYs PASS/408 unselected**. Docs/diff and independent criterion/status/surface inventory PASS; production/test inputs match the qualified image. No new HTTP or browser result is claimed.

```bash
make test TEST_ARGS='packages/cli/src/tui/terminal-interactions.test.ts packages/cli/src/cli/terminal-interactions-process.test.ts packages/cli/src/commands/handler.test.ts packages/core/src/extensions/terminal-component-ownership.test.ts packages/core/src/extensions/terminal-component.test.ts packages/core/src/extensions/extension-registry.test.ts packages/core/src/extensions/execution-hooks.test.ts packages/core/src/sdk/public-consumer.test.ts'
make typecheck
make test TEST_ARGS='tests/functional-parity/installed-executable.test.ts -t "owns native terminal confirmation and selection"'
```

Remaining closure work is the approved command/session-owned headless Server/Web operation, bounded authenticated input/reconnect/withdrawal and actual HTTP/browser effects, then reconciliation of the existing tools/provider/context/continuation/session map. Terminal success does not substitute for those boundaries. **Audit: IN PROGRESS — 17/56 closed (30.4%), 39 open (22 PARTIAL, five ABSENT, 12 TO BE DEFINED).**

## 42. PLG-10 / EXT-01 — Headless Delivery and Native Effect Closure

**2026-11-24 — PLG-10 and EXT-01: DONE for the approved bounded native scope.** All explicit PLG-10 completion effects below have concrete artifacts. EXT-01's approved executable terminal/headless capability is now delivered, not merely chosen or represented by a text callback. Broader EXT-02 stays PARTIAL: this does not certify every provider/virtual-model/MCP/host/lifecycle combination or foreign code/ABI compatibility. TERM-02's inline images/terminal protocols, other renderers/platforms and unrelated audit findings retain their own states.

### Native implementation and pinned comparison

Pi's focused component factory and Pi Web's Node headless render/input/disposal owner supply the functional comparison (§38); no upstream runtime campaign was executed. Native factories use AiHarness public contracts and remain on the trusted Node host. Shared Core `TerminalComponentHost` owns cached frames and request epochs independently of model runs. Server explicitly enables it and resolves allowed-root canonical cwd separately from saved trust on request/input. An idle command creates neither a run nor model-visible conversation data. Active model-tool UI also retires on run stop/settlement. Extension/hook/invocation ownership remains shared with terminal hosts; HTTP disconnect, session deletion, reload/workspace retirement and runtime shutdown revoke pending work and detach observation.

`AgentStateSnapshot.components` is complete passive reconnect state. Session-scoped `extension.component` deltas contain one changed frame or resolved ID, without a fake run ID, factory or completion value. Per-component SSE replacement coalescing avoids retaining whole-queue copies per render; unchanged animation frames are not republished, while admitted input advances revision. Native SGR/control filtering moved from CLI to Core and is reused, not independently approximated. Frames share existing declarative-interaction capacity (16 entries,128,000 bytes/record,512,000 bytes/session) and retain ≤16,384 UTF-8 bytes of redacted output. Headless viewport defaults80×24 and uses existing Server terminal resize bounds20–500/5–200.

Authenticated session/component input accepts the current head/revision and native text or ≤16 individual keys totaling16,384 UTF-8 bytes. Completion discards remaining batch keys rather than replaying into a replacement component. Safe cancellation remains exact-ID bound even after a frame update. Web's existing lazy dialog/ANSI renderer receives only inert text/styles; its bounded serial250-ms key batches retain per-key callbacks without increasing HTTP quotas or retrying429s. Session/view/sequence/ID guards prevent stale responses or queued input from targeting another view. No hard Node sandbox/preemption or rollback of privileged external effects is promised; invalid asynchronous render/input and cleanup rejections are observed rather than becoming unhandled publication.

### Completion audit: every explicit PLG-10 effect

| Required effect | Concrete native API and evidence |
|---|---|
| Alter an actual provider request | Loaded `reviewfixture` provider in `cli/fixtures/extension-execution-probe.mjs` asserts physical `MODEL_ONLY:initial`, transformed tool results, continuation and exclusion of private state. Fresh emitted print/JSON/RPC/regular/fullscreen execution passes all five cases. Real authenticated HTTP `extension-execution-http.test.ts` separately observes transformed messages and verifies the rewrite is absent from persisted user input |
| Gate/transform tools and outputs | Complete registry/execution-hook owners cover veto/order/cancellation/failure semantics and guarded host authority. The same loaded CLI/HTTP probe executes `HOOK_INPUT`, publishes `REPLACED_RESULT`/structured details and accepted usage4, preserves original accounting and continues after the fixed private failing result-hook diagnostic. No hook-created activation/store authority is inferred |
| Request a bounded continuation | Core SDK/execution-hook cases retain budget/withdrawal semantics; actual CLI provider asserts exactly the follow-up context, and real HTTP observes the three physical requests with one durable custom continuation. Hooks do not fabricate a user message, recursively restart a run or reset its budget |
| Manipulate native sessions/private state | SDK branch-hook/public-consumer owners and ten actual CLI state cases (memory/durable across print/JSON/RPC/regular/fullscreen) verify branch-relative restore/copy/private state and lifecycle. Actual HTTP loaded turn hooks append private entries without leaking them into physical provider requests; continuation/privacy/accounting remain separately checked |
| Present executable interactive terminal UI | §§39–41 shared lifecycle/owner binding plus fresh real regular/fullscreen component fixture: command, direct tool, physical model tool, exact input/results, resize, framed paste, Escape/Stop, disposal and restored model-tool draft. Final genuinely packed outside-checkout PATH-bin consumers rerun both hosts; not inferred from helper tests |
| Present native headless Web UI | Real HTTP opens an idle loaded command with no run/messages/model calls, rejects anonymous/factory/stale input, resizes frames and verifies trust/allowed-root refusal. Core input tests independently reject foreign-session IDs. Separate active model-tool cases accept or stop. Three emitted Server discovery variants independently exercise the public compiled headless command. Real Chromium invokes the command through the actual composer, edits native component state through bounded key batches, sends literal paste, reconstructs the cached frame after cold reload, resizes, cancels and withdraws on executable reload |
| Unload/cancellation ownership, not API spelling | Core lifecycle/ownership cases verify exact owner, invocation, hook unsubscribe/signal, late asynchronous factories, fixed errors and independent owners. Actual HTTP tests disconnect a fully received command request, revoke trust, reject a synthetic trusted-but-outside-allowed-root session, delete a session, reload and stop a model run; old component IDs refuse input. Browser reload closes the real pending component and rejects its old input; three disposal records and absent script execution are asserted |
| Preserve other host boundaries | Pinned Pi `modes/rpc/rpc-mode.ts:233–235` explicitly returns unsupported custom UI; AiHarness RPC retains its native text/dialog subset rather than gaining executable components by name alone. Print/non-TTY likewise acquire no renderer. Explicit SDK host composition remains distinct from a facade renderer; fresh copied emitted public runtime/declaration tests retain native names and negative calls |

### Coverage gap and focused evidence added

Existing terminal/public/registry/dialog coverage did not prove idle headless operation, cached frame passivity, frame revisions and bounded key batches, fresh allowed-root/trust input, or real browser restoration/retirement. The new Core headless owner has7 focused cases, while existing HTTP, emitted Server and browser fixtures are extended rather than introducing a parallel scenario framework. It also drains malformed async callback rejections in three focused shared-lifecycle cases. All accounts/providers/credentials are synthetic or loopback; no real-service opt-in, personal credentials or upstream plugin execution is introduced.

### Attempts and final receipts

- `/tmp/plg10-headless-first.log`: three files26 PASS. `/tmp/plg10-headless-ui-first.log`: five files58 PASS. `/tmp/plg10-headless-target.log`: four files33 PASS. `/tmp/plg10-headless-qualified.log`: nine files83 PASS. These intermediate source states are not substituted for final qualification.
- `/tmp/plg10-headless-browser-first.log` and frozen `/tmp/plg10-headless-browser-reproduction.log`: each one existing browser PASS/one new browser FAIL. First Enter selected the slash palette entry rather than submitting the command; the composer still contained `/component-proof` and no command response existed. Use the real Send control, preserving the required command/renderer assertions. Original artifacts remain in `/tmp/plg10-headless-browser-first-artifacts.tgz` and `/tmp/plg10-headless-browser-repro-results`; image `plg10-headless-browser-frozen` preserves the failed source/input state. No environment/toolchain cause is inferred.
- Corrected `/tmp/plg10-headless-browser-second.log` and later `/tmp/plg10-headless-browser-batched.log`: each two Chromium PASS/zero retries. Batching was qualified after a passing unbatched journey, not added to mask429 failures. Final scope adds the existing real package update/remove UI regression.
- Final `/tmp/plg10-final-tests.log`: **27 complete files/404 PASS**. `/tmp/plg10-final-types.log`: **workspace/parity types PASS**. `/tmp/plg10-final-installed.log`: **two genuine installed terminal PTYs PASS/408 unselected**. `/tmp/plg10-final-browser.log`: **three Chromium PASS/zero retries**, separately covering declarative active-run UI, executable idle native UI and real package replacement/withdrawal. No quota, request/assertion deadline or retry relaxation. Product/test SHA256 inputs match the passing image; docs/diff and independent criterion/status/surface inventory PASS.

Executed Docker qualification:

```bash
make test TEST_ARGS='packages/core/src/agent/terminal-component-host.test.ts packages/core/src/agent/runtime-interaction-queue.test.ts packages/core/src/extensions/terminal-component.test.ts packages/core/src/extensions/terminal-component-ownership.test.ts packages/core/src/extensions/extension-registry.test.ts packages/core/src/extensions/execution-hooks.test.ts packages/core/src/sdk/execution-hooks.test.ts packages/core/src/sdk/session-branch-hooks.test.ts packages/core/src/sdk/public-consumer.test.ts packages/cli/src/tui/terminal-text.test.ts packages/cli/src/tui/terminal-interactions.test.ts packages/cli/src/cli/terminal-interactions-process.test.ts packages/cli/src/cli/extension-execution-process.test.ts packages/cli/src/cli/extension-session-state-process.test.ts packages/cli/src/commands/handler.test.ts packages/server/src/api/extension-execution-http.test.ts packages/server/src/api/typescript-extensions-process.test.ts packages/server/src/api/queue-reconciliation-http.test.ts packages/server/src/api/queue-generation-http.test.ts packages/server/src/api/interaction-queue-http.test.ts packages/server/src/api/sse-channel.test.ts packages/server/src/runtime/runtime-lifecycle.test.ts packages/server/src/web-server.test.ts packages/web/src/services/api.test.ts packages/web/src/services/interaction-queue.test.ts packages/web/src/components/extension-interaction-dialog.test.ts packages/web/src/store/session-store.queue-reconciliation.test.ts'
make typecheck
make test TEST_ARGS='tests/functional-parity/installed-executable.test.ts -t "owns native terminal confirmation and selection"'
make test-e2e E2E_ARGS='e2e/interaction-live-boundary.spec.ts e2e/extension-execution-live.spec.ts -g "real extension runtime validates|real native headless component|native package Settings update-remove" --retries=0'
```

Every explicit PLG-10 completion effect and the approved EXT-01 capability above maps to actual artifacts; no required work remains within these bounded criteria. This does not close broader EXT-02, PLG-11 package changelogs, every renderer/profile/OS combination or the audit as a whole. **Audit: IN PROGRESS — 19/56 closed (33.9%), 37 open (20 PARTIAL, five ABSENT, 12 TO BE DEFINED).**

## 43. PLG-11 — Approved Publisher Notes Policy and Passive Core Reader

**2026-11-25 — PLG-11: ABSENT → PARTIAL; no criterion closure.** The user approved the four recommendations below and then clarified that their concern excludes only writing/maintaining AiHarness's own changelog. Reading optional publisher-provided plugin notes remains approved. This is neither deferral nor acceptance of an absent feature. AiHarness does not author, generate or human-review these notes; absent notes are normal.

### Approved policy versus delivered scope

| Decision | Pinned Pi / Pi Web | Approved native direction | Delivered in this lot |
|---|---|---|---|
| Eligible packages | Pi iterates loaded package extensions, not skill/prompt/theme-only packages | Cover all four selected active resource kinds using native identity/selection | Core reader, project masking, resource filters, configured/temporary sources and actual-root deduplication |
| Presentation | Pi fresh conversations only, optional condensed output; no dedicated equivalent found in pinned Pi Web | Fresh-session CLI, optional condensation; Web Settings consultation/unread indication; no unsolicited print/JSON/RPC text | Not yet delivered; explicit Core reads only |
| First encounter and seen state | Silent initial encounter; Pi advances recorded versions during collection | Silent initial baseline, then advance subsequent seen versions only after actual CLI presentation or explicit Web acknowledgement; isolate identity/scope/project; GET/collection is passive | No state reader/writer yet; the new read API accepts caller-owned numeric baselines and never advances them |
| Release window/downgrade | Pi numeric comparison above seen, without explicit installed upper bound; collection records current version | Numeric major/minor/patch buckets, `seen < entry <= installed`; no downgrade notification, retain highest seen version | Pure window/downgrade filtering; highest-seen persistence still open |

Upstream owners remain Pi `interactive-mode.ts` (`getExtensionChangelogUpdates`), `core/package-manager.ts` (`resolvePackageChangelogPath`), `utils/changelog.ts`, `core/source-info.ts` and `settings-manager.ts`, plus `docs/packages.md` in the pinned tree. Pi's own-application changelog is separate and is not an AiHarness authoring requirement. No upstream runtime or plugin execution is claimed.

### Native implementation and coverage gap

Existing package tests cover source resolution, metadata, resources and activation but not publisher notes. Core `plugins/package-release-notes.ts` adds inert heading/fence parsing with numeric bounds; public `PluginService.getReleaseNotes({cwd, afterVersions?})` returns `PluginReleaseNotes`/per-package states and entries. Its default explicit read has no baseline and returns parsed entries through the installed version; future hosts must implement the approved silent initial baseline rather than automatically displaying that whole result.

The optional local default is `CHANGELOG.md`; native `aiHarness.changelogPath` selects a confined relative file, empty disables, and ill-typed fields keep the convention. Files must be bounded regular single-link UTF-8 text. Held-parent reads and root/metadata checks refuse unsafe links/escapes/schemes/changes. Each failure has a fixed per-package state with no failed body; missing files remain normal. Reader output does not enter catalogue snapshots or durable package state. Fresh trust is rechecked before publishing workspace-controlled results. No installation, refresh, subprocess, import, telemetry, download, HTML/JS execution or remote-image acquisition occurs.

A call examines at most100 selected candidates, explicitly reporting `truncated`; note files retain the existing256-KiB text bound, <=1,000 second-level sections and2-MiB aggregate accepted entry-array budget. A package that cannot fit does not consume remaining note capacity or prevent smaller independent entries. These bounds do not raise existing catalogue, HTTP or manager limits. Five focused service cases and seven parser cases cover four kinds, scope/filter masks, trust withdrawal, configured/temporary deduplication, missing/custom/disabled paths, links/hardlinks/escapes/UTF-8/size, candidate/aggregate bounds, fenced/inert publisher content, unchanged durable bytes and no processes. Existing copied emitted public-consumer runtime/declarations exercise the native read API, valid/invalid baseline types and rejection of Pi aliases. This is not a genuinely packed installed consumer.

### Attempts and qualification

- `/tmp/plg11-core-first.log`: new targeted scope11 PASS/31 unselected. The later candidate-bound test was not yet present.
- `/tmp/plg11-core-owning.log`: eight files174 PASS/one FAIL. The new emitted consumer incorrectly passed an options object to the existing positional `PluginService` constructor. Frozen image `plg11-core-first-frozen` reproduces this in `/tmp/plg11-core-reproduction.log`; fix the fixture, not the public constructor.
- `/tmp/plg11-core-qualified.log`: eight files175 PASS/one FAIL. The initial bound fixture requested101 temporary sources and was correctly rejected by the existing100-source resolver limit. Frozen `plg11-core-bounds-frozen` reproduces it in `/tmp/plg11-core-bounds-reproduction.log`. Correct the fixture to100 temporary sources plus one independently registered package; no quota relaxation.
- `/tmp/plg11-core-final-owning.log`: eight files175 PASS/one FAIL. The positive/negative declaration consumer's TypeScript child exited with `SIGSEGV`, no diagnostic stdout/stderr. Cause is undetermined. The attempt remains failed.
- Exact full command replay in the same image/input state `plg11-core-segv-frozen`, `/tmp/plg11-core-segv-reproduction.log`: **eight complete files176 PASS**. The signal did not reproduce in that replay; this does not retroactively turn the failed attempt into a pass or establish an environment/toolchain cause.
- `/tmp/plg11-core-types.log` and final `/tmp/plg11-core-final-types.log`: **workspace/parity types PASS**. The six changed production/test inputs match the full passing image byte-for-byte (`/tmp/plg11-core-source-{host,image}.log`). CLI package-command and Server configured-package tests above are existing regressions, not release-note presentation evidence. No new HTTP/browser/installed-consumer campaign is claimed.
- `/tmp/plg11-core-docs.log`: documentation links/versioning PASS (111 Markdown files/1,645 local links); diff whitespace PASS. Independent Docker `/tmp/plg11-core-inventory.log`:56 unique IDs, all seven statuses and11 surface totals agree. The first checker bind-mount attempt did not provide a Python file (`/tmp/plg11-core-inventory-bind.log`); explicit `docker cp` supplies the unchanged checker/report for the passing assertion.

Executed Docker scope (the frozen replay uses the same test arguments):

```bash
make test TEST_ARGS='packages/core/src/plugins packages/core/src/sdk/public-consumer.test.ts packages/cli/src/cli/package-command.test.ts packages/server/src/runtime/configured-plugin-service.test.ts'
make typecheck
```

Remaining: silent initial baseline and isolated highest-seen persistence, presentation/acknowledgement ownership, fresh-session/resume/condensed CLI behavior and Web Settings/unread UI, plus separate real-host tests. Do not mark PLG-11 DONE from the parser, passive reader or copied emitted Core alone. **Audit: IN PROGRESS — 19/56 closed (33.9%), 37 open (21 PARTIAL, four ABSENT, 12 TO BE DEFINED).**

## 44. PLG-11 — Native Seen State, CLI/Web Delivery and Closure

**2026-11-25 — PLG-11: PARTIAL → DONE for the four approved policies in §43.** The passive Core foundation was committed in `fb3b55d6`. The user explicitly requested continuation through closure. All required state and host effects below now have concrete evidence; broader audit/EXT-02 work is not promoted. No AiHarness changelog is authored, generated or human-reviewed: the feature reads optional publisher text, does not certify its accuracy, and treats absence normally.

### Native implementation

Core public `getReleaseNoteStatus` is passive and adds first-encounter/unread metadata plus a SHA256 publication/scope receipt. Explicit `initializeReleaseNotes` records only missing initial baselines, including valid packages with absent/disabled optional notes. It never advances an existing version. `acknowledgeReleaseNotes` rereads current eligibility/content and requires one exact key/receipt; callers cannot supply a version. Numeric highest-seen watermarks survive downgrades and restart. Global identities share across workspaces, project native keys retain project identity, and temporary keys additionally include the invocation project. Existing package locks/private fsynced atomic writes protect optional `releaseNoteVersions` in version-1 `plugins.json`; malformed tracking state refuses writes rather than resetting. The existing2-MiB state ceiling and1,000-watermark bound remain finite; note bodies and receipts are not persisted or added to catalogues. Status contains full entries plus their bounded unread subset.

CLI invokes the shared presenter only after a fresh real interactive screen exists. Initial tracking is silent; resumed/forked sessions and print/JSON/RPC do not enter presentation or initialization. Both hosts control-filter/redact publisher text and await output/flush before acknowledging its exact receipt. `collapseChangelog` now has an actual startup consumer for package/version-only condensation; the unrelated own-app `lastChangelogVersion` remains stored-only. Only explicit flag/prompt process trust overrides are forwarded, never cached saved/default trust.

Authenticated no-store `GET /api/plugins/release-notes` does not write or install. The exact note read/init/ack routes bypass lazy provider-credential initialization after normal auth/Origin/rate guards; they cannot trigger configured credential commands/acquisition. A cold-ingress HTTP probe proves no session credential-initialization hook is called, with ordinary ingress as a positive control. Administrator `POST /release-notes/initialize` is separate from `POST /release-notes/acknowledge`, whose only additional authority fields are `key`/`receipt`. Normal Origin/capability/allowed-root/fresh-trust checks apply; unknown fields/client versions fail400, changed/unavailable/foreign publications fail409. Settings consults literal publisher text in native details/pre elements, reports unread package counts, restores cold unread state, and advances subsequent seen versions only on explicit Mark as read. Initialization/ack errors remain visible. Workspace/trust remounts and request epochs refuse late view replacement. No plugin browser JS, HTML evaluation, automatic images, telemetry or model run is introduced.

### Completion audit: every approved policy

| Required behavior | Concrete evidence |
|---|---|
| Cover extension-, skill-, prompt- and theme-bearing packages | Complete Core `plugins/plugin-service.test.ts` reruns the four-kind notes fixture, native whole-package project masking, empty resource filters, configured/temporary selection and actual-root deduplication. Default/custom/empty/missing paths, unsafe links/escapes/hardlinks/UTF-8/size and aggregate/candidate bounds retain fresh coverage; no import/process/passive durable write |
| Fresh-session CLI with optional condensation; no resumed/machine output | `cli/package-release-notes.test.ts` verifies output-before-ack, failed output leaves unread, resumed suppression and body-free condensation. Actual emitted regular/fullscreen fixture runs initial1 silently, resumes an empty durable session at installed2 without presentation, then opens a fresh session showing2 and a condensed fresh3 without its body. While2 is pending, actual print/JSON/RPC children stay silent about notes, retain seen1, and JSON/RPC output parses as machine records. No genuinely installed consumer is inferred |
| Web consultation and unread indication without model work | Real Chromium release-notes case installs through actual Settings, sees initial0 unread, refreshes to2/unread1, reads literal script/image-looking publisher text, excludes future3, cold-reloads with unread1, explicitly marks read to0, then downgrades1 silently and upgrades3 to unread1. DOM has no script/img, the script marker is false, model POST count is0 and executable import/factory effects remain empty. Existing update/remove browser regression separately passes |
| Silent initial baseline; later advance only after effective CLI output or explicit Web ack | Core missing/available first-encounter, initialization-not-advancement, exact receipt/body-change refusal and restart cases; copied emitted public Core runtime/declarations call read/init/ack and reject client version authority. HTTP independently verifies unchanged durable bytes across GET, anonymous401, ordinary-user write403, unknown-version400, stale409, fresh trust revocation409 and valid ack200. Collection alone never acquires seen authority |
| Identity/scope/project isolation and highest-seen numeric window | Core separates global/project/temporary baselines, keeps global unread state after project initialization, isolates temporary state by project and rejects a foreign-workspace receipt. Downgrade acknowledgement cannot lower the watermark; restart followed by3 reports only3. Parser tests preserve simple numeric buckets and `seen < entry <= installed`, prerelease/build folding, fenced examples and inert content |
| Optional notes, not AiHarness release-note production | Missing-note baseline followed by publisher-added2 becomes unread. No own-app changelog file, authoring generator, human-review workflow, network asset resolver, Pi metadata alias or automatic remote refresh is added |

### Attempts retained and final qualification

- `/tmp/plg11-host-types-first.log` and `/tmp/plg11-seen-first.log`: initial types PASS and new state case PASS. `/tmp/plg11-hosts-first.log`:43 PASS/one FAIL; the new HTTP install fixture omitted the existing required `action: install`. Frozen `plg11-host-first-frozen` reproduces that400 in `/tmp/plg11-hosts-reproduction.log`; only the fixture request is corrected.
- `/tmp/plg11-hosts-qualified.log`:46 PASS/two new PTY FAIL. Frozen `/tmp/plg11-tty-reproduction.log` repeats both. Their source was outside the CLI's allowed cwd and package resolution warned `install-failed`; the fixture moves inside its allowed root. The presenter additionally forwards the CLI's explicit process trust grant, using the existing native admission policy rather than promoting saved/default trust. Corrected `/tmp/plg11-hosts-second.log`: five files53 PASS, including both PTYs and copied emitted public Core.
- Browser `/tmp/plg11-browser-first.log` and frozen `/tmp/plg11-browser-reproduction.log`: each new case FAIL with timeout, masked initially by cleanup. Artifacts: `/tmp/plg11-browser-first-artifacts.tgz`, `/tmp/plg11-browser-repro-results`; same-source image `plg11-hosts-ui-frozen`. Separate diagnostic `--trace=on` run `/tmp/plg11-browser-trace.log` passes; it does not convert those failed attempts or prove an environment cause. Intermediate single-case `/tmp/plg11-browser-second.log` also passes, but is not final qualification.
- Combined `/tmp/plg11-final-browser.log`: old update/remove PASS/new notes FAIL. Frozen same-source full replay `/tmp/plg11-browser-final-reproduction.log` instead fails the old reload with HTTP500 and does not run notes; that distinct failure's cause remains undetermined. Artifacts stay in `/tmp/plg11-browser-final-failed-artifacts.tgz` and `/tmp/plg11-browser-final-repro-results`.
- `/tmp/plg11-browser-diagnostic.log` preserves the primary error: after cold reload, the restored Settings backdrop intercepts a click on the underlying Settings button. The fixture confused a lazy Plugins panel not yet visible with a closed modal. It now awaits the restored modal/category instead of toggling Settings behind it; details opening is idempotent and visibility asserted. No forced click, request/assertion timeout extension, quota change or in-case429 retry. Primary errors remain logged before cleanup. Diagnostic artifacts remain `/tmp/plg11-browser-diagnostic-artifacts.tgz`.
- `/tmp/plg11-final-owning.log`: intermediate13 files224 PASS; `/tmp/plg11-qualified-browser.log`: corrected two Chromium PASS. Final initialization-error visibility is subsequently included in the qualification below.
- `/tmp/plg11-qualified-owning.log`: final15 files240 PASS/one FAIL in the pre-existing package batch-cancellation fixture: its `started` marker was absent at its unchanged5-second bound. Cause is undetermined. Exact full frozen replay `plg11-qualification-frozen`, `/tmp/plg11-qualified-owning-reproduction.log`: **15 complete files241 PASS**. The failed attempt is retained separately, not retroactively passed or attributed to the environment.
- `/tmp/plg11-qualified-types.log`: **workspace/parity types PASS**. `/tmp/plg11-final-qualified-browser.log`: **two Chromium PASS/zero retries**. Final cold-ingress review then identifies that new note routes still inherited general credential initialization. The strengthened HTTP fixture copied into the unchanged older `plg11-qualification-frozen` image fails its cold-initialization assertion in `/tmp/plg11-cold-red.log` (setup FAIL/four unexecuted cases), proving the gap. Exact note-route bypasses are added without bypassing authentication/Origin/capabilities/rate limits; ordinary ingress still initializes credentials.
- Final `/tmp/plg11-cold-final-owning.log`: **15 complete files241 PASS**, including cold note GET/initialization passivity and ordinary-ingress control. `/tmp/plg11-cold-final-types.log`: **workspace/parity types PASS**. `/tmp/plg11-cold-final-browser.log`: **two Chromium PASS/zero retries** for notes and update/remove. No new packed installed-consumer, emitted Server, upstream runtime, live-service account or universal OS campaign is claimed.
- The18 product/owning-unit/real-boundary inputs match the passing `plg11-complete-qualified` image byte-for-byte (`/tmp/plg11-complete-source-{host,image}.log`). Documentation `/tmp/plg11-complete-docs.log`:111 Markdown files/1,649 local links PASS; whitespace PASS. Independent Docker `/tmp/plg11-complete-inventory.log`:56 unique criteria, all seven status counts and11 surfaces agree, with PLG-01–11 DONE and EXT-02 PARTIAL.
- The shared intercepted Settings fixture separately gains an empty canonical note-status response, avoiding an unhandled404 from the new panel. `/tmp/plg11-mocked-browser.log`: **two intercepted Chromium regressions PASS/zero retries** (npm/Git/path administration and untrusted-project/global separation). These are transport regressions, not substitutes for the two real note/update-remove browser journeys.

Executed Docker qualification:

```bash
make test TEST_ARGS='packages/core/src/plugins packages/core/src/sdk/public-consumer.test.ts packages/cli/src/cli/package-release-notes.test.ts packages/cli/src/cli/terminal-interactions-process.test.ts packages/cli/src/cli/package-command.test.ts packages/cli/src/tui/terminal-settings.test.ts packages/cli/src/tui/terminal-text.test.ts packages/server/src/api/extension-execution-http.test.ts packages/server/src/runtime/configured-plugin-service.test.ts packages/web/src/services/api.test.ts packages/web/src/components/settings-locale.test.ts'
make typecheck
make test-e2e E2E_ARGS='e2e/extension-execution-live.spec.ts -g "native package Settings (release-notes|update-remove)" --retries=0'
make test-e2e E2E_ARGS='e2e/settings.spec.ts -g "gère les plugins npm/git/path|verrouille les packages projet" --retries=0'
```

Every approved PLG-11 effect maps above to real source/test/process/HTTP/browser artifacts; no required work remains within this bounded native criterion. **PLG-01–11: DONE. Audit: IN PROGRESS — 20/56 closed (35.7%), 36 open (20 PARTIAL, four ABSENT, 12 TO BE DEFINED).**

## 45. EXT-02 — Effect Reconciliation and Host-Control Arbitration

**2026-11-26 — EXT-02 remains PARTIAL.** The user requested work on EXT-02 after the assistant proposed reconciliation first and arbitration before adding new powers/policy. This lot performs that reconciliation; it does not relabel PLG-10/EXT-01 receipts as universal extension parity, implement unapproved authority, or accept any gap. Inspected AiHarness state: clean `d02153c7`. Both upstream checkout HEADs were rechecked and still match the exact Pi/Pi Web commits in §1. No upstream code was executed.

### Evidence classification and reconciled starting map

The following rows are subdivisions of the existing EXT-02 criterion, not new audit IDs. Prior §§12–44 retain their original qualified source/date/host scope. Source/API inspection proves a contract boundary, not an actual user journey. An API name mismatch alone is never an effect gap; conversely, importing Core and constructing a separate agent does not control the currently selected host session.

| Existing effect family | Native effect already supported and evidence | Residual distinction / next work |
|---|---|---|
| Executable model tools | Owned `registerTool`, shared admission/progress/nested execution and rich results; §§12/42 actual CLI/HTTP effects and separate host receipts | Do not infer arbitrary changes to the active host tool selection from registering another tool |
| Commands/options | `registerCommand`, `registerOption`/`getOption`; native CLI/RPC/Server dispatch and selected startup argv in package lots | Command handlers receive limited runtime contexts, not the host's command dispatcher, session selector, model selector or queue controller |
| Providers/virtual models/MCP | Native owned providers, virtual routing and registered MCP sources exist. Fresh registry/Core router/MCP and limited HTTP subset below passes45 cases | Distinguish factory registration from current-host selection, transparent builtin replacement, live catalogue synchronization and immediate MCP connection |
| Model-visible input/context | `before:agent`/`before:provider`, with physical transformed requests observed in §42 | Core normalized messages/options are not an unqualified physical payload/header/response/stream interception contract |
| Tool/output transforms | Native veto/input/final text/public tool-result hooks, normalized accounting and `before:model`; §42 and its owners | Existing contract has explicit boundaries for reasoning, physical identity, nested results and non-conversational models; no arbitrary new interception power follows |
| Execution flow | Successful-turn/settlement hooks and bounded continuations, including actual persisted custom follow-ups | A continuation within an existing run is not an out-of-band idle prompt, steer/follow-up queue control, current-run abort or host shutdown |
| Sessions/private state | Writable `SessionManager` exposes create/update, title, fork/branch, compaction and custom entries/messages; §§13/42 restore durable active ancestry | Some metadata changes already affect later Server configuration; per-turn thinking is resolved from the session in `runtime/services.ts`. This does not provide a uniform current-host selector/queue/session switch across CLI/RPC/Server. The native manager is not missing CRUD; actual host coupling must be checked separately |
| Terminal UI | EXT-01 native focused components, dialogs and owned input/resize/disposal, with actual emitted and installed PTYs | No persistent custom transcript/tool/entry renderer, Markdown-display transformer, plugin shortcut registration or editor replacement contract is established by focused components |
| Browser UI | Node headless components, declarative dialogs and inert text/widgets; §42 actual idle/model UI, cold restoration and withdrawal | No plugin JS/React/DOM requirement. Do not copy Pi CLI-only editor/theme/footer powers into Web by assumption; pinned Pi Web itself has UI no-ops/refusals |
| Apply/remove live effects | Owned generations, contribution layers, explicit reload/restart and withdrawal in §§24–42; fresh MCP replacement/unregister/HTTP withdrawal below | Existing retirement must extend to any new host capability; it cannot be bypassed by retaining a raw controller or issuing an HTTP loopback request |

### Source-backed residual families: recommendations, not approvals

| Family | Pinned Pi / Pi Web | AiHarness observed contract and consequence | Recommendation requiring a decision |
|---|---|---|---|
| Live host control | Pi `core/extensions/types.ts:346–475,1779–1863` exposes current-run abort/idle/pending state, message injection/steer/follow-up, model/thinking/tool selection and command-only session actions. `runner.ts:932–1017` binds current-host closures rather than raw journal mutation. Pi Web binds its inner session and command actions, but `rpc-manager.ts:2777–2809` explicitly cancels new/fork/switch; navigation/reload have their own implementations | Core `ExtensionRuntimeContext` has session manager, provider snapshot, notifications and optional tools/UI, but no typed current-host prompt/queue/abort/selection/switch capability. Actual CLI `commands/handler.ts:319–341`, RPC `rpc/rpc-server.ts` tool-context composition and Server `api/agent-routes.ts` command-context construction confirm that distinction. This is not absence of every selection effect: Server already consumes session configuration, including per-turn thinking; reuse that behavior rather than duplicating it. `AgentRuntime.start/stop/queue` and SDK handles exist, but are not injected as current-host extension authority | Add optional owner/session/generation-bound host capabilities in bounded lots, not Pi method aliases. Start with messages/queue/current-run stop. Explicitly decide billable idle-turn initiation; command-only navigation/model/tool changes follow separately. No implicit process-wide Server shutdown or credential/default writes |
| Provider replacement and live registration | Pi `types.ts:1864–1939` documents builtin override/unregister restoration and immediate post-load registration | `providers/index.ts:684–690` explicitly rejects protected builtin names. Native custom aliases and virtual models are real alternatives; At this checkpoint CLI synchronized extension provider instances on construction/reload (`commands/handler.ts`), not automatically after every extension command. §69 subsequently delivers explicit registry-local builtin overlays and active publication to all native host maps without weakening that global guard. A factory is globally registered immediately, so absence of live host catalogue effects must not be inferred without a host-specific test | Prefer explicit native aliases and approved host selection first. If transparent builtin override/live catalogues are required, decide ownership, authentication, original-provider profile identity, rollback and refresh policy before implementing overlays. Merely removing the guard is not approved |
| Physical transport interception | Pi `types.ts:922–950,1677–1683` supplies payload replacement, assembled-header mutation, response and parsed-stream observations; custom transports must propagate the corresponding callbacks | AiHarness `BeforeHookMap` transforms normalized context/options and has no corresponding general extension hooks. A custom native provider can implement its own transport, but this does not prove transparent interception of every builtin's assembled/authenticated request or stream | Reconcile selected physical transports first. Prefer bounded/redacted observation and non-sensitive header additions; payload/auth-header mutation needs separate economic/security and ownership decisions. Do not claim global absence of custom transport functionality |
| Persistent rendering/editor/shortcut integration | Pi `types.ts:181–320,1729–1775` exposes persistent header/footer/editor/theme and message/entry/tool/Markdown render registration plus shortcuts. Pi Web `rpc-manager.ts:2760–2774` returns empty editor/theme data or no-ops/refuses several such operations | Native focused components/text panels and user-owned fixed action/keybinding configuration are not owned transcript renderer/editor/shortcut registrations. Replacing `before:message` text changes durable/model-visible content and is not a display-only substitute | Select needed functional effects independently. Native owned shortcuts and Node display-only adapters are plausible follow-ups; browser execution remains excluded. Do not silently treat the previously approved focused component API as approval for every global renderer/editor hook |
| MCP activation timing | Pi `types.ts:1941–1979` documents immediate connection after registration outside initial load. Native registration/configuration and file precedence are otherwise comparable | `mcp/registered-servers.test.ts` explicitly requires passive registration/no connection; native `McpSessionHost` prepares/connects at the authorized prompt boundary, and unregister/replacement retires bindings/content. Fresh real HTTP verifies passive registration and reload/workspace withdrawal | Keep current passivity unless immediate activation is explicitly selected. If needed, add a host-owned authorized connect/refresh operation without a fake model run, rather than connecting from catalogue reads or silently changing registration side effects |

These families include evidence still needed as well as deliberate current native boundaries; they are not five accepted exclusions, five absent subsystems, or new independent criteria. The shared extension event bus is already native; no foreign event aliases are proposed. More detailed lifecycle/input/shell interception must be assessed at the actual dispatch boundary, not inferred from a similarly named observational event.

### First decision to unblock implementation

**Recommended option A:** authorize the first bounded native host-control lot: extension-originated user/custom messages, steer/follow-up through existing queue admission, and current-run stop. An idle message may start a real, potentially billable model turn only through the host's ordinary trusted/session-scoped admission. Capture owner/generation/session/caller lifetime; refuse retained stale handles, foreign workspaces, stopped/deleted sessions and inadmissible queue/tool/model state. Preserve native user versus custom journal provenance, accounting, cancellation and round/queue limits. CLI/RPC/Server/browser require distinct tests; SDK composition is explicit. Do not export a raw `AgentRuntime`, global controller or process-exit capability.

**Option B:** begin only with non-starting run/queue observations and current-run stop; leave model-triggering sends for a later arbitration. This is safer/narrower but does not recover idle message injection.

**Option C:** retain the current boundary without adding host controls. This leaves EXT-02 PARTIAL unless the user later explicitly accepts a bounded exclusion; it is not automatically GAP ACCEPTED.

Session navigation/compaction/reload, active model/thinking/tool changes, provider overlays, wire hooks, renderer/editor/shortcut integration and immediate MCP activation are not implicitly authorized by A. Pi Web's cancelled new/fork/switch actions are specifically not justification to grant those powers to the native Web host.

### Focused validation and limits

Existing coverage was identified before considering new tests: `extensions/extension-registry.test.ts`, `providers/virtual-models.test.ts`, `mcp/registered-servers.test.ts`, Server `api/mcp-content-http.test.ts` and `api/virtual-model-http.test.ts`. These already cover actual owned registrations, virtual routing/accounting, inert MCP configuration, real local stdio peers/retained content, file precedence, unregister/replacement/stale results and bounded HTTP withdrawal. No new scenario framework or redundant tests were added.

```bash
make test TEST_ARGS='packages/core/src/extensions/extension-registry.test.ts packages/core/src/mcp/registered-servers.test.ts packages/core/src/providers/virtual-models.test.ts packages/server/src/api/mcp-content-http.test.ts packages/server/src/api/virtual-model-http.test.ts'
```

`/tmp/ext02-reconciliation-owning.log`: **five complete files45 PASS** in Docker. This is fresh Core/source-HTTP evidence only, not new emitted CLI/Server, genuinely installed, browser, upstream runtime or real-account evidence. No product/runtime/build/lockfile changes are made; therefore no new typecheck or unrelated full campaign is claimed. `/tmp/ext02-reconciliation-docs.log`: `make lint-docs` PASS (111 Markdown files/1,650 local links) and `git diff --check` PASS. `/tmp/ext02-reconciliation-inventory.log`: independent Docker assertion PASS for56 unique criteria, all seven status counts and11 surface totals, unchanged20 DONE/20 PARTIAL/four ABSENT/12 TO BE DEFINED. First host-control arbitration remains pending; approval is required before changing the product contract.

**EXT-02: PARTIAL. Audit: IN PROGRESS — 20/56 closed (35.7%), 36 open (20 PARTIAL, four ABSENT, 12 TO BE DEFINED).**

## 46. EXT-02 — Approved Option A and Core Host-Control Ownership

**2026-11-26 — Option A approved; EXT-02 remains PARTIAL.** After the pinned Pi explanation, the user explicitly selected native message/queue/current-run control, including potentially billable idle model turns. This approval does not cover the other §45 families. This first implementation lot supplies a public Core admission/ownership contract, not an automatically active host controller. Do not claim actual message delivery, a model call, queue mutation or a stopped run from these primitive tests.

### Delivered Core contract

Core `extensions/host-control.ts` exports `createExtensionHostControl` and native `ExtensionHostControl`, message/scope/options/result types through the public root. A host explicitly supplies canonical absolute workspace/session scope, owner signal, fresh authorization and send/stop callbacks. Scope and callback references are captured before awaits; scope and copied messages are frozen. Core discovers no runtime/provider/credentials/session, opens no files and owns no independent queue or model loop.

The text-only first contract distinguishes user from custom messages. User delivery accepts steer/followUp; custom additionally carries its native type, optional triggerTurn and nextTurn. Data is copied through bounded own-JSON validation (64 KiB including envelope) before asynchronous authorization. Missing/invalid/accessor/oversized contents and unknown authority fields refuse without dispatch; a missing JS send argument never becomes stop. Flags/provenance are retained for the eventual adapter, not interpreted into model work here. This first text payload is not an accepted permanent exclusion of other message content.

Every action requires literal-true fresh authorization. Owner/caller signals withdraw pending authorization/dispatch and late rejections are observed. Fixed results are accepted/refused/cancelled/failed without raw exceptions. Accepted means host admission, not model completion or durable stop settlement. Already-admitted host work is not rolled back, and privileged callbacks cannot be forcibly preempted. Host adapters must bind actual allowed roots/fresh trust/session existence, capture the intended current run before their own asynchronous work, avoid stopping a replacement run, enforce native queue/turn limits and preserve custom versus user journal/accounting semantics. These are integration requirements, not delivered runtime claims.

Optional `ExtensionRuntimeContext.hostControl` is wrapped for actual registered commands/tools and context-bearing hooks. It combines exact extension generation, invocation, tool/caller and hook unsubscribe/signal lifetimes, and rejects host/context session or cwd mismatches. Invocation return/throw/unload retires retained handles; same-ID replacement cannot revive them. Independent owner invocations remain live. Tool execution captures original host authority before context-transforming hooks, and hook patches restore the original host instead of propagating a retired per-hook control. The existing component wrapper becomes a shared host-capability wrapper; explicit before-tool host signals now reach its ownership lifetime. Frozen execution-hook views and absent-host/synchronous legacy behavior are preserved.

No process exit, shutdown, raw runtime/controller, model/tool/provider selection, navigation, reload, physical wire hook, persistent renderer/editor or immediate MCP connection is exported. CLI/RPC/Server/browser do not inject the new optional control yet; explicit SDK-host composition is separate from an SDK facade auto-controller.

### Coverage gap and bounded evidence

Existing component/hook tests did not cover message/run-admission ownership, immutable host scope, message provenance/data bounds, fresh authorization or retained send/stop handles. The new `extensions/host-control.test.ts` has11 cases; `extensions/host-control-ownership.test.ts` has9, exercising real registry commands/tools/hooks, not just a manually bound function. Existing component lifecycle/ownership, registry/execution hooks and SDK branch/effect scenarios are rerun rather than rewritten. Public `sdk/public-consumer.test.ts` independently imports copied emitted Core outside the checkout, admits a synthetic callback, checks withdrawal and compiles positive/negative declarations (immutable scope, no raw runtime/shutdown, no user nextTurn authority). This is not genuine pack/install or actual host/model evidence.

- `/tmp/ext02-control-first.log`: six files61 PASS/one public emitted-consumer FAIL. Bounded JSON copying intentionally produces a null-prototype object; the new consumer asserted an ordinary plain message. `/tmp/ext02-control-reproduction.log` in unchanged `ext02-control-first-frozen` reproduces the assertion failure. The validated message envelope is now normalized to a frozen plain object without weakening own-data validation; no environment cause is inferred.
- `/tmp/ext02-control-types-first.log`: workspace/parity types PASS before that normalization. Final `/tmp/ext02-control-qualified.log`: **nine complete files114 PASS**; `/tmp/ext02-control-qualified-types.log`: **workspace/parity types PASS**. No deadline, queue/turn budget, quota or retry relaxation. No new actual CLI/RPC, HTTP/emitted Server, installed or browser campaign is claimed.
- The six changed production/test inputs match the passing image `ext02-control-qualified` byte-for-byte (`/tmp/ext02-control-source-{host,image}.log`). `/tmp/ext02-control-docs.log`:111 Markdown files/1,652 local links and whitespace PASS. Independent Docker `/tmp/ext02-control-inventory.log` verifies56 unique IDs, all seven statuses and11 surfaces; counts remain20 DONE/20 PARTIAL/four ABSENT/12 TO BE DEFINED.

Executed Docker qualification:

```bash
make test TEST_ARGS='packages/core/src/extensions/host-control.test.ts packages/core/src/extensions/host-control-ownership.test.ts packages/core/src/extensions/terminal-component.test.ts packages/core/src/extensions/terminal-component-ownership.test.ts packages/core/src/extensions/extension-registry.test.ts packages/core/src/extensions/execution-hooks.test.ts packages/core/src/sdk/public-consumer.test.ts packages/core/src/sdk/execution-hooks.test.ts packages/core/src/sdk/session-branch-hooks.test.ts'
make typecheck
```

Remaining under already-approved A: actual host-bound idle and queued user/custom sends, current-run stop targeting and durable settlement, caller/reload/workspace/session retirement, and distinct CLI/RPC/HTTP/browser proofs. Reuse existing host queues and admission rather than building a parallel message engine. Other §45 changes still need their own arbitration. **Core sub-lot validated; EXT-02: PARTIAL. Audit: IN PROGRESS — 20/56 closed (35.7%), 36 open (20 PARTIAL, four ABSENT, 12 TO BE DEFINED).**

## 47. EXT-02 option A — actual detached runtime and Server/Web binding (2026-11-26)

This bounded successor to §46 delivers actual shared-runtime and normal Server/Web effects, not CLI/RPC completion or a blanket EXT-02 closure. Approved option A is unchanged; no provider/navigation/wire/persistent-renderer/immediate-MCP authority is inferred. Explicit SDK runtime composition remains distinct from a facade auto-grant.

### Delivered effects and ownership

- Explicit `AgentRuntime` request/canonical-cwd resolvers compose owned host controls. `captureHostControl` binds executable epoch before adapter awaits; actions capture the current run before fresh authorization. Canonical allowed-root/trust, session object/cwd, caller/owner/epoch, deletion/reload/close, pending start/terminal settlement and replacement-run guards fail closed. A stop never targets a replacement. Queued accepted work is not retroactively undone by invocation return; pending authority is withdrawn.
- User/custom trigger sends start real ordinary model work when idle. Custom quiet context uses native custom-message persistence without a model or fake user; active quiet context flushes at safe post-tool/prompt boundaries. Custom nextTurn context enters the next actual run ahead of its initial input and clears on stop/reload/delete/scope retirement. Active/future messages share the existing 100-entry limit and existing `AgentMessageQueue`; optional queue provenance fields preserve native custom versus user records. Ordinary accounting/turn/retry/tool budgets remain authoritative.
- `admissionOnly` detaches invocation cancellation once native run admission occurs, so ending the command does not kill the accepted model turn. Normal start cancellation is unchanged. Server commands capture epoch before session awaits; model tools use run-lifetime controls. No raw runtime/controller or process shutdown capability reaches plugins.
- `runtime/agent-run-policy.ts` is shared with ordinary HTTP starts, preserving effective provider/model/thinking/tools/codemode/instructions/limits. Normal Server mode explicitly composes the capability; exclusive provider-administration mode does not. No new HTTP raw-runtime endpoint exists. A plugin returning a refused action remains normal command output, not automatic HTTP403.

### Missing coverage addressed and qualification

The primitive's fake callbacks did not prove model work, message journal provenance, queue ordering, durable stop, or real host admission. Eight new runtime cases cover actual idle/custom/quiet/nextTurn/active queues, pending-policy cancellation, opt-in absence, retained epoch/scope/deletion/trust and capacity. Existing runtime prestart/progress/queue/settlement/interaction owners are reused. Actual authenticated HTTP additionally exercises command sends/stop, trust denial, retained handles and real model-tool quiet send/self-stop. Real Chromium drives commands on a saved empty session, observes server-originated model runs without a client `/agent/runs` POST, preserves one user across the later custom-trigger turn, treats custom HTML inertly and cold-restores both responses.

Preserved failures, not retroactive passes:

- `/tmp/ext02-runtime-first.log`: initial build failed on potentially undefined pending queue; corrected explicit guard. `/tmp/ext02-runtime-second.log`:17 PASS for the first six runtime cases plus existing interaction queue owner. `/tmp/ext02-runtime-types-first.log` and `/tmp/ext02-server-types-first.log` preserve earlier type attempts.
- `/tmp/ext02-server-first.log`: HTTP expected403 but the command correctly returned200 with `{status:'refused'}`; interrupted cleanup contaminated the next case. Same-image `ext02-server-first-frozen` reproduction `/tmp/ext02-server-reproduction.log` retained. The fixture now asserts the action result/no model work and restores trust in finally. `/tmp/ext02-server-second.log`: three files22 PASS.
- `/tmp/ext02-browser-first.log`: draft session fixture never dispatched a command. Same-source `ext02-browser-first-frozen` reproduces it (`/tmp/ext02-browser-reproduction.log`, archived initial/replay artifacts). Fixture now creates a persisted empty session without a model and waits for its command palette, without changing draft-session navigation policy.
- `/tmp/ext02-browser-second.log`: pre-control reload returned sanitized500. Full frozen `ext02-host-policy-frozen` replay `/tmp/ext02-browser-second-reproduction.log` did not reproduce500; instead it reached a wrong fixture expectation that Mock echoes user text. Cause of500 remains undetermined, not attributed to environment. Assert the actual fixed Mock response plus the separately visible/persisted user marker. `/tmp/ext02-browser-third.log`: one real Chromium PASS; no force-click, deadline/quota relaxation or in-case retry.
- `/tmp/ext02-server-qualified.log`:15 files100 PASS/two FAIL. `ext02-server-qualified-frozen` reproduces both (`/tmp/ext02-server-qualified-reproduction.log`): the new tool-send scenario omitted the existing review hook's bounded continuation (three physical requests, not two); the old deferred-MCP owner omitted already-present public result details. Independent pre-change `ext02-control-qualified` replay `/tmp/ext02-runtime-baseline-reproduction.log` reproduces that exact metadata mismatch. Corrected exact expectations, no runtime metadata/continuation change or weakened match.

The initial full `/tmp/ext02-server-final-owning.log` had15 complete files102 PASS before final stop-target review. Review found old `stop(oldRunId)` cleared replacement-session nextTurn data before native active-run rejection. `/tmp/ext02-old-stop-red.log` preserves the first regression attempt (seven PASS/one throw); corrected expectation then proves the lost queue (`/tmp/ext02-old-stop-queue-red.log`, seven PASS/one FAIL). Both frozen overlays retain unchanged production bytes. Move queue clearing after `requireActive`; the extended existing replacement-run case now proves the refused old stop preserves replacement nextTurn data.

`/tmp/ext02-server-stop-qualified.log` then reports98 PASS/four unexecuted with a SIGSEGV worker error in unchanged `tool-settings.test.ts`; `/tmp/ext02-server-stop-browser.log` reports pre-control reload500 in update-remove, two later cases not run. Preserve both failures/artifacts. A private synthetic-only error-logging overlay (`/tmp/ext02-server-diagnostic.cjs`, `/tmp/ext02-reload-diagnostic.log`) runs all three cases without reproducing500; it is not a product input or qualification witness. Causes of worker SIGSEGV/reload500 remain undetermined. Full unmodified same-image replay is a separate witness, not retroactive conversion: `/tmp/ext02-server-stop-replay.log`: **15 complete files102 PASS**; `/tmp/ext02-server-stop-types.log`: **workspace/parity types PASS**; `/tmp/ext02-server-stop-browser-replay.log`: **three real Chromium PASS/zero retries**. Frozen final source is `ext02-server-host-qualified`. `/tmp/ext02-server-qualified-types.log`: **workspace/parity types PASS**. `/tmp/ext02-server-qualified-browser.log`: **three real Chromium PASS/zero retries**, covering the new host-control case and existing release-notes/update-remove regressions. Nine final product/owner inputs match `ext02-server-host-qualified` byte-for-byte (`/tmp/ext02-server-source-{host,image}.log`). `/tmp/ext02-server-docs-verified.log` reports111 Markdown files/1,653 local links PASS; its subsequent inventory invocation failed because that checker expects `/tmp/AUDIT-1.md`. Separate corrected `/tmp/ext02-server-inventory.log` independently verifies56 IDs/seven statuses/11 surfaces PASS. Earlier documentation-container setup failures (missing mounted Makefile/script/LICENSE) remain in `/tmp/ext02-server-docs-{invocation-failed,script-missing,license-missing}.log`; these were incomplete validation containers, not source-link failures. Final combined `/tmp/ext02-server-docs-complete.log` rechecks the final documentation and independent inventory PASS; whitespace PASS. This lot claims source HTTP, actual development Server/browser and reused copied emitted Core evidence, not new emitted Server, installed-consumer or CLI/RPC control effects.

```bash
make test TEST_ARGS='packages/core/src/agent/runtime packages/core/src/extensions/host-control.test.ts packages/core/src/extensions/host-control-ownership.test.ts packages/core/src/sdk/public-consumer.test.ts packages/server/src/api/extension-execution-http.test.ts packages/server/src/api/virtual-model-http.test.ts packages/server/src/api/queue-reconciliation-http.test.ts packages/server/src/api/tool-settings.test.ts'
make typecheck
make test-e2e E2E_ARGS='e2e/extension-execution-live.spec.ts -g "native package Settings (host-control|release-notes|update-remove)" --retries=0'
```

Remaining already-approved A work: native CLI/RPC composition and separate emitted/installed host effects/retirement proofs. Other §45 families still require separate arbitration, not implicit approval from A. **Detached runtime/Server-Web sub-lot validated; EXT-02 remains PARTIAL. Audit: IN PROGRESS — 20/56 closed (35.7%), 36 open (20 PARTIAL, four ABSENT, 12 TO BE DEFINED).**

## 48. EXT-02 option A — native RPC composition and installed execution (2026-11-26)

Approved A now reaches the real RPC controller, not just a callback or a parallel runtime. Non-RPC CLI and other §45 policies are not implicitly delivered/approved. RPC startup explicitly supplies its canonical allowed-root resolver; controls require the existing fresh trust resolver. Commands/model tools receive only owner/session/cwd-scoped send/stop. Actions capture `ActiveRun` before asynchronous admission, reject replacement/settling runs, and observe invocation/unload, session/cwd/deletion, navigation, EOF/close and operator abort. Extension stop touches only its captured run; operator abort also withdraws pending host authority without closing the controller. Accepted idle work owns an independent native run controller, not the command lifetime.

User/custom sends reuse normal literal prompt preparation, queue modes, image/native user handling, shared provider/tool loop, retries/limits, accounting and journal. Custom quiet context never manufactures a user or extra model call; safe post-tool/prompt flushing preserves tool pairing. Custom nextTurn uses the same bounded queue primitive, shares the existing 100-entry capacity with native sends, and remains session/cwd scoped across consumption/retirement. Mixed batches preserve individual custom/user provenance. `JsonEventStream` now encodes multiple native inputs/custom types and quiet message pairs without starting an artificial agent. Ordinary user/image JSON remains covered by existing owners. No raw controller/process shutdown, terminal component renderer, custom builtin-provider overlay or public physical wire hook is granted.

### Coverage gaps, distinct boundaries and retained failures

Previously RPC commands and native queues were separately covered, without actual extension-owned admission or custom JSONL provenance. Seven focused `rpc-host-control.test.ts` cases now cover quiet/idle/nextTurn/custom sends, active scheduling, self-tool send/stop, retained handles, fresh trust, bounded queues/navigation, operator/EOF cancellation and replacement-run stop. Existing complete RPC/JSON/session process owners are reused. The new hard-coded Mock fixture runs emitted RPC in memory/durable modes, proves live custom versus user records, five accounted model responses, queued/quiet effects, interrupted stop/durable settlement and restart. Its synthetic Mock instance transport is test setup, not a new provider-startup/wire-hook API or live-account option. One separate outside-checkout locally packed/installed PATH-bin case reuses that durable fixture; copied emitted execution alone is not installed evidence.

- `/tmp/ext02-rpc-first.log` and `/tmp/ext02-rpc-types-first.log`: initial build TS2322 because prepared blocks may be absent; exact sources archived `/tmp/ext02-rpc-build-first-source.tgz`. Preserve optional prepared-input blocks instead of changing user/image persistence/output semantics. No executed-test credit from the failed build.
- `/tmp/ext02-rpc-second.log`: three files52 PASS/one stale MCP metadata expectation FAIL; `ext02-rpc-first-frozen` reproduces it (`/tmp/ext02-rpc-metadata-reproduction.log`). Initial baseline `/tmp/ext02-rpc-metadata-baseline.log` terminates with SIGSEGV139 before a verdict; cause undetermined. Separate complete pre-change `ext02-server-host-qualified` replay `/tmp/ext02-rpc-metadata-baseline-full.log` reports35 PASS/the same one metadata FAIL. Correct the exact expectation to include already-present result details, without altering product metadata.
- `/tmp/ext02-rpc-hosts-first.log`: four files64 PASS/two new emitted fixture FAIL. `ext02-rpc-hosts-first-frozen` standalone durable replay reproduces timeout (`/tmp/ext02-rpc-hosts-reproduction.log`, retained root). Diagnostic-only fixture output `/tmp/ext02-rpc-fixture-diagnostic.log` establishes startup `Model "host-proof/mock-model" not found`; no host action had occurred. Fixture now uses the known Mock model and privately stubs only its synthetic transport after startup, rather than extending provider selection policy. `/tmp/ext02-rpc-fixture-corrected.log`: both emitted memory/durable paths PASS with the same production bytes and unchanged deadlines.
- `/tmp/ext02-rpc-qualified-owning.log`:23 complete files314 PASS; `/tmp/ext02-rpc-installed-first.log`: one genuine installed PASS/410 unselected; `/tmp/ext02-rpc-qualified-types.log`: workspace/parity PASS. Final ownership review adds operator-abort admission withdrawal: `/tmp/ext02-rpc-abort-red.log` in `ext02-rpc-abort-red-frozen` proves six PASS/one FAIL against the previous production bytes (pending idle send was still accepted). Abort now retires host lifetime/parked context; extension stop remains exact-run only. The new regression separately proves fresh subsequent commands still work.

Final `/tmp/ext02-rpc-final-owning.log`: **23 complete files315 PASS**, including two new emitted RPC journeys plus reused CLI/RPC/JSON/private-state regressions. `/tmp/ext02-rpc-final-types.log`: **workspace/parity types PASS**. `/tmp/ext02-rpc-installed-final.log`: **one genuinely packed/installed outside-checkout RPC PATH-bin PASS/410 unselected**, not whole installed-suite credit. Eight changed product/owner inputs match frozen `ext02-rpc-host-qualified` byte-for-byte (`/tmp/ext02-rpc-source-{host,image}.log`); `/tmp/ext02-rpc-docs.log` separately reports111 Markdown files/1,654 local links, whitespace and independent56-ID/seven-status/11-surface checks PASS. No quota/deadline/turn-budget relaxation, force input, account credentials or retry switch. No new HTTP/browser or non-RPC CLI control evidence is claimed.

```bash
make test TEST_ARGS='packages/cli/src/rpc packages/cli/src/cli/json-output.test.ts packages/cli/src/cli/extension-session-state-process.test.ts packages/core/src/extensions/host-control.test.ts packages/core/src/extensions/host-control-ownership.test.ts'
make test TEST_ARGS='tests/functional-parity/installed-executable.test.ts -t "executes owned session messages and stop through the actual installed RPC PATH-bin"'
make typecheck
```

Remaining under approved A: non-RPC CLI adapters and separate actual terminal/headless/installed effects, plus outstanding emitted Server-specific control proof. Other §45 authority/policy families still require arbitration. **RPC sub-lot validated; EXT-02 remains PARTIAL. Audit: IN PROGRESS — 20/56 closed (35.7%), 36 open (20 PARTIAL, four ABSENT, 12 TO BE DEFINED).**

## 49. EXT-02 option A — native CLI input/queue/model effects (2026-11-26)

The approved text-message/control subset now uses CLI's existing physical input lifetime, prompt preparation, interactive queue, native provider/tool loop and journal/accounting. `CommandContext` supplies only an optional scoped factory to real command/manual-tool contexts; model tools receive the same owned capability. Regular/fullscreen command sends can start billable idle work without per-send confirmation. Print/JSON keep positional slash text literal; their existing model-tool contexts gain actual sends/stop, not a new command dispatcher. No raw controller/process/shell shutdown, provider/navigation/wire/persistent-renderer or immediate-MCP authority is introduced.

### Delivered safety and behavior

Actions capture the exact conversation-controller record before fresh canonical allowed-root/project trust checks and bind session object/cwd, executable epoch and command/tool/caller lifetimes. A private admission barrier keeps caller cancellation linked through hooks/native initial append, then transfers accepted work to the run. Ending the command cannot cancel the admitted turn. Pending hook admission, moved/deleted/foreign session/cwd, reload commit, navigation, operator interrupt and shutdown withdraw authority/parked context. Model stop only aborts its captured conversation; a subsequent ordinary turn remains usable.

Custom quiet messages persist native custom provenance, render once as inert system text and flush at safe post-tool/prompt boundaries without extra model calls. Triggered custom messages do not become users. Custom nextTurn context remains in-memory until native consumption before initial input; it is not a durable queue acknowledgement. Active/future queues share the existing 100-entry cap. Mixed JSON batches preserve individual native inputs; interrupted custom queue data is never restored as a user editor draft. Native image preparation, selected provider/model/thinking, tool permissions, limits, cancellation and accounting stay in their existing paths.

### Coverage and preserved qualification history

Existing five-mode execution/private-state tests did not cover real CLI host admission, message provenance, quiet/nextTurn queues, deferred-admission cancellation or model-tool self-stop. Four focused variants reuse the existing process owner/fixture conventions. Headless print/JSON exercise model-tool sends, quiet/steer/custom follow-up/nextTurn, distinct JSON roles, preserved images/user paths and stopped durable accounting under ordinary headless exit semantics. Both real TTY hosts additionally prove zero-model quiet/parked context, idle user/custom billing after invocation retirement, exact scope movement refusal, full parked-queue reload retirement, deferred-admission Ctrl+C, saved-trust refusal, model-tool stop, no custom restored draft and a later successful turn. Hard-coded synthetic transport/default-model descriptors are local fixtures, not live-account modes or new provider authority.

- `/tmp/ext02-main-first.log`: three complete existing owner files111 PASS; `/tmp/ext02-main-types-first.log`: workspace/parity PASS before adding new probes.
- `/tmp/ext02-main-effects-first.log`: owning file eight PASS/one fullscreen fixture FAIL; unchanged `ext02-main-effects-first-frozen` reproduces it (`/tmp/ext02-main-fullscreen-reproduction.log`, retained root). The fixture submitted/awaited subsequent commands before native dispatch completion. First correction adds command-result/visible prompt waits; `/tmp/ext02-main-fullscreen-corrected.log` still exposes native busy refusal because a cached ready footer during reload is not reload completion. Require the actual reload result before ready; same production bytes plus corrected fixture `/tmp/ext02-main-fullscreen-qualified.log` PASS. No forced input, wait-bound extension or in-case retry.
- `/tmp/ext02-main-qualified-owning.log`:13 files245 PASS/one fullscreen fixture FAIL; `/tmp/ext02-main-installed-first.log`: genuine installed regular/JSON PASS, fullscreen FAIL/411 unselected. `ext02-main-second-frozen` reproduces the latter stage (`/tmp/ext02-main-second-reproduction.log`, retained root): a streamed answer plus cached ready footer preceded conversation settlement, so the next slash command was correctly refused while the response was running. Fixture-only receipts deferred past existing native agent:end/error events now complement visible output/prompt waits; these are not a public completion API or manufactured model result. Explicitly prove a fresh turn after stop and non-restoration of pending custom text. Remove the duplicate system/command display introduced by this lot, with no renderer expansion.
- `/tmp/ext02-main-effects-second.log`: one complete file nine PASS after readiness correction, before final queued-discard/deferred-cleanup assertions. Historical failures remain failures, not converted into passes.

Final `/tmp/ext02-main-final-owning.log`: **13 complete files246 PASS**, including all four new emitted journeys and reused command/JSON/interactive settlement/trust/tool JSON/image/settings/stream-error/length/private-state owners. `/tmp/ext02-main-final-types.log`: **workspace/parity types PASS**. `/tmp/ext02-main-installed-final.log`: **three genuinely packed/installed outside-checkout PATH-bin PASS (regular/fullscreen/JSON), 411 unselected**. The TTY fixture observes eight physical requests/16 actual tokens including stop and subsequent reuse; headless observes five/ten across normal execution and its separately stopped process. Five changed product/owner inputs match `ext02-main-host-qualified` (`/tmp/ext02-main-source-{host,image}.log`); `/tmp/ext02-main-docs.log` separately reports111 Markdown files/1,657 local links, whitespace and independently recomputed56 IDs/seven states/11 surfaces PASS. No new RPC/HTTP/browser or emitted Server-specific qualification is claimed from these CLI cases.

```bash
make test TEST_ARGS='packages/cli/src/commands/handler.test.ts packages/cli/src/cli/extension-execution-process.test.ts packages/cli/src/cli/json-output.test.ts packages/cli/src/cli/interactive-settlement-process.test.ts packages/cli/src/cli/trust-revocation-process.test.ts packages/cli/src/cli/tool-json-process.test.ts packages/cli/src/cli/image-preparation-process.test.ts packages/cli/src/cli/context-settings-process.test.ts packages/cli/src/cli/stream-error-process.test.ts packages/cli/src/cli/length-stop-process.test.ts packages/cli/src/cli/extension-session-state-process.test.ts packages/core/src/extensions/host-control.test.ts packages/core/src/extensions/host-control-ownership.test.ts'
make test TEST_ARGS='tests/functional-parity/installed-executable.test.ts -t "executes owned session messages and stop through the actual installed main PATH-bin"'
make typecheck
```

Remaining A evidence boundary: specifically emitted Server control effects. Other §45 authority/policy families still need arbitration, and first text-only A does not permanently exclude other content kinds. **CLI sub-lot validated; EXT-02 remains PARTIAL. Audit: IN PROGRESS — 20/56 closed (35.7%), 36 open (20 PARTIAL, four ABSENT, 12 TO BE DEFINED).**

## 50. EXT-02 option A — independent emitted Server control witness (2026-11-26)

No product/authority change. This closes the specifically emitted Server evidence boundary left by §§47–49, not EXT-02 as a whole or every possible message content kind. The approved text-message/control subset now has separate actual runtime, source HTTP, development browser, emitted CLI/RPC/Server and genuinely installed CLI/RPC witnesses. The explicit SDK facade still acquires no automatic host controller; arbitrary browser plugin code and other §45 powers remain unapproved.

### Owning coverage reused, not multiplied

Existing `api/typescript-extensions-process.test.ts` already starts compiled Server/Core in a disposable child and covers direct/manifest/package discovery, trust, passive inventory, authenticated reload, actual tools, failed-workspace withdrawal and headless components. Its direct case now additionally invokes the compiled global command/control path; the other two discovery cases retain their original scope. No parallel fixture framework, new HTTP loopback capability for plugins or added model engine is introduced. The transport is a hard-coded synthetic Mock stub; only the trusted test harness holds runtime services, while the loaded command receives its normal scoped `context.hostControl`.

Actual authenticated commands prove quiet/nextTurn zero-model state, real idle user/custom starts, cancelled retained invocation, steer/custom follow-up and quiet placement in physical model inputs. A separate current run is stopped and durably settles before another normal turn succeeds; parked nextTurn data is withdrawn on stop. Fresh saved trust refusal adds no model work. Seven physical requests include one interrupted/unreported-usage request; only six successful reports count, yielding12 actual tokens and five users/five native custom entries, never fake users. Cold compiled Server restart reconstructs those native entries/users/tokens; a fresh command generation does not retain the old module's control. Existing TypeScript tool reload/withdrawal assertions still execute afterward.

`/tmp/ext02-emitted-server-first.log`: **three complete files16 PASS** (three emitted Server discovery cases, five source-HTTP extension owner cases and eight real runtime-control cases). `/tmp/ext02-emitted-server-types.log`: **workspace/parity types PASS**. No failure/deadline/quota/retry relaxation occurred in this additional lot; earlier receipts in §§46–49 remain historical. Eight production/owner inputs match frozen `ext02-emitted-server-qualified` (`/tmp/ext02-emitted-server-source-{host,image}.log`); `/tmp/ext02-emitted-server-docs.log` separately reports111 Markdown files/1,657 local links, whitespace and independent56-ID/seven-state/11-surface checks PASS. This is emitted Server evidence, not a packed/installed Server distribution or a new browser/account certificate.

```bash
make test TEST_ARGS='packages/server/src/api/typescript-extensions-process.test.ts packages/server/src/api/extension-execution-http.test.ts packages/core/src/agent/runtime-host-control.test.ts'
make typecheck
```

### Closure audit and next approval boundary

A's native text sends, custom provenance, idle billing, existing queue admission/limits, scoped current-run stop and lifetime/trust/canonical/session fencing now have concrete host effects, not just accepted callback results. The original text-only envelope is unchanged; other content combinations are not silently excluded or certified. No Core/helper witness is relabelled as installed/HTTP/browser/emitted evidence.

EXT-02 cannot close from A alone. The still-unapproved §45 choices are (1) active model/thinking/tool selection and command-only session/navigation/reload coupling beyond existing manager CRUD; (2) builtin-provider overlays/live catalogue policy versus native aliases/virtual models; (3) physical payload/auth/header/response/stream interception; (4) persistent display-only rendering/editor/shortcut ownership beyond focused components; (5) immediate MCP activation versus current passive registration/authorized prompt preparation. Pi Web's explicit new/fork/switch cancellation remains a real host distinction, not permission to add it. These are not five accepted exclusions, and no blanket GAP ACCEPTED is recorded.

Recommended next decision: separately authorize an owner/session/generation-scoped **active-selection lot** using only already-admitted provider/model/thinking/tool choices and current-host admission, without implicit credential/default writes, builtin replacement, session switching, process shutdown, wire/rendering or MCP changes. Assess the remaining families independently before claiming criterion closure. **Emitted Server sub-lot validated; EXT-02 remains PARTIAL. Audit: IN PROGRESS — 20/56 closed (35.7%), 36 open (20 PARTIAL, four ABSENT, 12 TO BE DEFINED).**

## 51. EXT-02 — approved Pi/Pi Web active-selection control, Core and RPC lot (2026-11-26)

After the §50 proposed active-selection decision, the user explicitly requested the same control as Pi/Pi Web. This approves native current-host model/thinking/tool control, not another request to reapprove A, a foreign ABI or unrelated credential/builtin/wire/persistent-renderer/MCP authority. Main CLI and Server-Web selection adapters are already in this approved scope and still need implementation/qualification; do not ask the same arbitration again.

### Pinned semantics and native effects

Pinned Pi `agent-session.ts:2659–2680,2786–2810` selects the current session model with configured authentication, without global defaults unless explicitly requested, and clamps thinking to model capabilities. `types.ts:1815–1849`/`agent-session.ts:1607–1630` expose active/configured tools and ignore unknown/hidden tools; changes affect the next model turn. Pinned Pi Web's inner session applies corresponding model/thinking/tool choices (`rpc-manager.ts:1131,1679–1681,1828–1829`); this is source review, not an upstream runtime execution. Existing AiHarness RPC selectors already provide model admission/session persistence/thinking clamp. The missing capability was an owned extension binding and active declaration selection, not a new credential/model engine.

Core public `createExtensionHostSelection` and immutable types add optional `hostControl.selection`. Passive `read` returns provider/model/thinking and current/cached admitted active/available tool names. `apply` accepts one bounded exact-key model/thinking/tools mutation, never credentials/default/persistence flags. Own JSON is copied before awaits, bounded64 KiB/1,000 tool names/256-character identifiers, and frozen. Unknown/accessor/oversized input refuses before authorization; extra host state fields fail without leaking them. Each read/write reauthorizes; owner/caller cancellation withdraws pending authority and drains late errors. Registry binding requires parent control, selection child and invocation scope to agree and retires retained handles on invocation return/unload; existing context-patch protection preserves captured authority.

RPC composes actual selectors: configured authentication/catalogue/source-map/revision/scope/trust checks before model publication, native `selectModel`/`selectThinking`, and active-name filtering against admitted static/dynamic declarations. Passive reads never prepare MCP or discover models. Explicit model selection retains ordinary discovery/offline behavior. Unknown/hidden/host-excluded names are ignored; empty selection removes all declarations without granting hidden callability or crossing configured tool limits. The next physical provider call, including one after a model tool in the same run, consumes the actual selected provider/model/clamped thinking/tool array. Global/project defaults and credential sources are unchanged. Navigation resets controller-local tool selection; ordinary abort does not undo admitted selections.

### Focused gaps and retained receipts

New Core owner cases exercise copy-before-await/frozen state, bounds/accessors/authority fields, read privacy, cancellation/late rejection and actual registry parent/child/context scope/lifetime. Two focused RPC cases add model-tool mutation with independent capture of the next physical request, unavailable authentication refusal, unchanged defaults and retained-handle cancellation. Existing emitted RPC memory/durable fixture additionally selects an already configured native alias, applies thinking clamp and an empty active set, and asserts every subsequent real request's selected model/thinking/tools. The same durable fixture independently runs outside the checkout through a genuinely packed/installed PATH-bin, with hard-coded synthetic transports only.

- `/tmp/ext02-selection-first.log`: five files68 PASS/one new next-turn fixture FAIL; types `/tmp/ext02-selection-types-first.log` PASS. `ext02-selection-first-frozen` reproduces failure (`/tmp/ext02-selection-reproduction.log`). Diagnostic `/tmp/ext02-selection-diagnostic.log` shows pretransport `Provider request options are invalid`: directly copying registered tool objects into a ChatToolDefinition array included executable functions/missing schemas. Normalize only name/description/default schema, not the product validation.
- `/tmp/ext02-selection-second.log`: six files78 PASS/three fixture FAIL; `/tmp/ext02-selection-installed-first.log`: one installed fixture FAIL/413 unselected. Unchanged `ext02-selection-second-frozen` reproduces all three (`/tmp/ext02-selection-second-reproduction.log`). The partial fixture correction still spread executable fields; emitted selection also requested `mock-model-2`, absent from that admitted native catalogue. Use exact declaration DTOs and a configured descriptor-based synthetic native alias instead of relaxing model admission. No environment explanation, quota/deadline/retry relaxation or real-account switch.
- Initial qualification `/tmp/ext02-selection-qualified.log`:24 complete files323 PASS; `/tmp/ext02-selection-qualified-types.log`: workspace/parity PASS. Final copied emitted public-consumer runtime and positive/negative declarations additionally prove exported selection availability, immutable state, withdrawal and no default-persistence flag: `/tmp/ext02-selection-final.log`: **25 complete files326 PASS**; `/tmp/ext02-selection-final-types.log`: **workspace/parity types PASS**. `/tmp/ext02-selection-installed-second.log`: **one genuine packed/installed RPC PATH-bin PASS/413 unselected**. Two emitted memory/durable paths are distinct from source controller/Core and genuinely installed evidence; no Main CLI/HTTP/Server/browser selection credit is claimed. Eight final product/owner inputs match `ext02-selection-rpc-qualified` byte-for-byte (`/tmp/ext02-selection-source-{host,image}.log`); `/tmp/ext02-selection-docs.log` separately reports112 Markdown files/1,666 local links, whitespace, all25 topics indexed exactly once (new count within10%) and independent56-ID/seven-status/11-surface checks PASS.

```bash
make test TEST_ARGS='packages/core/src/extensions/host-selection.test.ts packages/core/src/extensions/host-control.test.ts packages/core/src/extensions/host-control-ownership.test.ts packages/core/src/sdk/public-consumer.test.ts packages/cli/src/rpc packages/cli/src/cli/extension-session-state-process.test.ts packages/cli/src/cli/json-output.test.ts'
make test TEST_ARGS='tests/functional-parity/installed-executable.test.ts -t "executes owned session messages and stop through the actual installed RPC PATH-bin"'
make typecheck
```

Remaining approved selection work: Main CLI and detached-runtime/Server-Web bindings, live next-turn consumers and distinct emitted/installed/HTTP/browser evidence. Passive state is not complete remote catalogue/schema discovery; no blanket equivalence or accepted exclusion is inferred. Other §45 authority families remain separate. **Core/RPC active-selection lot qualified; EXT-02 remains PARTIAL. Audit: IN PROGRESS — 20/56 closed (35.7%), 36 open (20 PARTIAL, four ABSENT, 12 TO BE DEFINED).**

## 52. EXT-02 active selection — Main CLI live consumers (2026-11-26)

Already-approved scope, no new arbitration or authority. Main CLI supplies the same optional owned selection child to actual commands/manual tools/model tools. It reuses existing `availableCommandModels`/`selectCommandModel` rather than invoking a command dispatcher or bypassing model configuration. Canonical saved trust/session/cwd/epoch/caller fencing and source-map/revision checks protect publication. Model/thinking persist to the current session, not global/project defaults; tool-name selection intersects the native loadout. Navigation/deletion/committed reload reset local selection; ordinary cancellation does not undo admitted choices. No credentials, builtin override, navigation/reload grant, wire hook, persistent renderer or immediate MCP connection is added.

The necessary live effect is not just updating metadata: `performInput` previously captured its provider/model for the whole conversation. Physical provider calls and queued-image preparation now refresh current selection; `resolveTools` intersects fresh actual admitted declarations with selected names on each turn. This preserves physical response identity/accounting and native images/trust/tool budgets while allowing a model tool to select the next request. Passive snapshots use static/cached admitted names, not new discovery/activation work.

### Focused existing coverage extended

The existing four-mode `extension-host-control-main.mjs` probe now uses another configured synthetic native provider/model, requests clamped thinking and retains only `stop_tool` (unknown names ignored). Its subsequent physical transports independently assert the selected model/thinking/tool array. Regular/fullscreen additionally prove the retained selection cancels; settings-file contents remain unchanged. The probe keeps its earlier current-run stop/host reuse, deferred-admission cancellation, scope movement/reload/full parked queues/trust denial/custom provenance/image/JSON evidence. No duplicated fixture framework or live-account switch. First selection over admitted declarations is not a blanket certificate for every deferred tool exposure or remote activation combination.

- `/tmp/ext02-selection-main-types-first.log`: initial build FAIL (three undefined provider/provider-name type errors after replacing a startup snapshot with live variables); exact attempted source archived `/tmp/ext02-selection-main-build-first-source.tgz`. Explicit configured-provider narrowing fixes typing without skipping runtime checks. No executed-test credit from the failed build.
- `/tmp/ext02-selection-main-first.log`: two complete files103 PASS, including existing handler cases and all nine emitted effect probes. `/tmp/ext02-selection-main-types-second.log`: workspace/parity PASS.
- Final `/tmp/ext02-selection-main-qualified.log`: **14 complete files252 PASS**, reusing complete handler/JSON/settlement/trust/tool-JSON/image/settings/output/length/private-state and Core ownership owners. `/tmp/ext02-selection-main-types-qualified.log`: **workspace/parity types PASS**. `/tmp/ext02-selection-main-installed.log`: **three genuinely packed/installed Main PATH-bin PASS (regular/fullscreen/JSON), 411 unselected**. Source/emitted and genuine installed scopes remain separate; no Server/HTTP/browser selection effect is inferred.

Three changed product/owner inputs match frozen `ext02-selection-main-qualified` (`/tmp/ext02-selection-main-source-{host,image}.log`); `/tmp/ext02-selection-main-docs.log` separately reports112 Markdown files/1,666 local links, whitespace, all25 topics indexed once with the new estimate within10%, and independent56-ID/seven-state/11-surface checks PASS. Existing queue/turn/quota/deadline limits and retries are unchanged.

```bash
make test TEST_ARGS='packages/cli/src/commands/handler.test.ts packages/cli/src/cli/extension-execution-process.test.ts packages/cli/src/cli/json-output.test.ts packages/cli/src/cli/interactive-settlement-process.test.ts packages/cli/src/cli/trust-revocation-process.test.ts packages/cli/src/cli/tool-json-process.test.ts packages/cli/src/cli/image-preparation-process.test.ts packages/cli/src/cli/context-settings-process.test.ts packages/cli/src/cli/stream-error-process.test.ts packages/cli/src/cli/length-stop-process.test.ts packages/cli/src/cli/extension-session-state-process.test.ts packages/core/src/extensions/host-control.test.ts packages/core/src/extensions/host-control-ownership.test.ts packages/core/src/extensions/host-selection.test.ts'
make test TEST_ARGS='tests/functional-parity/installed-executable.test.ts -t "executes owned session messages and stop through the actual installed main PATH-bin"'
make typecheck
```

Remaining approved selection work: detached runtime/Server-Web adapter and actual live model/tool consumers, with distinct HTTP/emitted Server/browser proof. Other §45 policy families and unqualified combinations remain open, not accepted gaps. **Main CLI active-selection lot qualified; EXT-02 remains PARTIAL. Audit: IN PROGRESS — 20/56 closed (35.7%), 36 open (20 PARTIAL, four ABSENT, 12 TO BE DEFINED).**

## 53. EXT-02 active selection — detached runtime and Server/Web effects (2026-11-26)

Continuation of the already-approved Pi/Pi Web model/thinking/tool control, not a new authority decision. Audited changes build on `a02d88af` with the nine product/test inputs below; pinned Pi/Pi Web HEADs remain `69a6993486acee850d14a4a1547daa4a167228ad` / `432366bd510c72ce7b678a6cb1220f9cac1ed56c` (`/tmp/ext02-selection-server-pins.log`). No upstream execution, credential/default writes, builtin replacement, navigation, physical wire interception, persistent renderer or immediate MCP activation is claimed.

### Native composition and real consumers

- Core `agent/runtime.ts` explicitly composes the optional child only when host callbacks exist. Session object/canonical cwd/trust, executable/invocation/caller lifetime and captured run generation fence mutation. Host callbacks receive `isCurrent` and must recheck it after asynchronous lookup before native publication. An idle → replacement run → idle transition cannot revive the pending old selection.
- Server `runtime/agent-selection-policy.ts` / `services.ts` opt in only in normal mode. Passive reads use effective settings and admitted names without catalogue discovery/MCP preparation. Explicit model selection uses configured native providers/catalogue, authentication, available/enabled models, environment locks, source stability and fresh canonical/trust/configuration checks before session-only provider/model/thinking persistence. Tools remain a local admitted-declaration subset, not a settings-file change.
- Physical turns and queued-image preparation use the explicit selected provider/model. Initial ordinary run model choices are not silently replaced by session defaults. Actual prepared declarations intersect selected names, and a selected model without tool support cannot retain tool declarations. Selection-aware runtimes retain full native thinking levels; bare-runtime legacy `max` → `xhigh` remains unchanged and separately tested.
- Core `agent/events.ts` adds payload-free `extension.selection` notifications, never fabricated model work. Web `components/ChatView.tsx` rereads canonical session/effective settings under view/sequence, refresh-version and newer-setting-intent guards. Session provider presentation stays view-local; explicit later operator provider choice clears its override without a defaults write. Browser code remains inert native presentation, not extension JavaScript.

### Focused existing owners, separate evidence

Existing coverage proved message/control effects, but did not prove these selection consumers. Reused owners now cover the missing behavior rather than adding a parallel fixture framework:

| Boundary | Qualified additional effect |
|---|---|
| Core `agent/runtime.test.ts` | Physical next-turn full native reasoning versus unchanged bare-runtime legacy behavior |
| Actual authenticated HTTP `api/extension-execution-http.test.ts` | Model tool selects the next model/clamped thinking/only `review_probe`; physical options assert all three. Retained selection cancels; unconfigured/disabled models and pending lookup superseded by a replacement run refuse. Four physical requests including the replacement, no defaults-file write by extension selection |
| Compiled Core/Server `api/typescript-extensions-process.test.ts` | Existing direct-discovery command selects model/thinking/empty declarations; subsequent physical calls inspect options. Prior seven-request/12-reported-token custom/stop/restart witness remains intact. Other manifest/package discovery cases are not separate selection journeys |
| Real Web `e2e/extension-execution-live.spec.ts` | Idle command selection updates the visible canonical model with no run, message or client model POST; native sends then use the saved model and cold reload restores it. Three separate real package/provider regression cases preserve ordinary lifecycle/selection boundaries |

This is compiled Server evidence, **not a genuinely packed installed Server distribution**. CLI/RPC installed receipts remain their own §§51–52 evidence. Tool selection still intersects admitted static/cached declarations; deferred exposure/activation combinations are not certified or accepted exclusions. Ephemeral tool-name selection is not promised across cold runtime restart.

### Failed attempts and corrections retained

- Initial `/tmp/ext02-selection-server-first.log`: three complete files20 PASS; `/tmp/ext02-selection-server-types-first.log`: workspace/parity PASS before Web composition.
- `/tmp/ext02-selection-server-second.log`, `...-types-second.log`, `/tmp/ext02-selection-browser-first.log`: Web build TS2554 (three arguments to a two-argument effective-configuration API), no executed-test/browser credit. Exact source archive `/tmp/ext02-selection-server-build-second-source.tgz`; corrected call uses the native two-argument API. `/tmp/ext02-selection-server-third.log`: two files14 PASS; types third PASS; browser second one real PASS.
- `/tmp/ext02-selection-max-red.log`, frozen `ext02-selection-max-red-frozen`: bare-runtime case PASS/new selection-aware case FAIL, proving legacy coercion incorrectly flattened native `max` to `xhigh`. Fixed only selection-aware forwarding; legacy case remains protected.
- `/tmp/ext02-selection-server-qualified-{owning,types,browser}.log`: build TS2345 from incorrectly narrowing a session provider ID to builtin `ProviderType`, no executed credit. Exact archive `/tmp/ext02-selection-server-build-qualified-source.tgz`; view-local state now admits native string IDs. Subsequent `/tmp/ext02-selection-server-final-{owning,types,browser}.log`:170 PASS/types PASS/four real PASS before final stale-generation regression.
- `/tmp/ext02-selection-current-red.log`, frozen `ext02-selection-current-red-frozen`: five PASS/one FAIL, old pending model lookup accepted after replacement run. The fresh host generation callback plus captured last run ID prevent publication. `/tmp/ext02-selection-server-scoped-owning.log`:169 PASS/one FAIL only at an incorrect five-call fixture expectation after the refusal assertion passed; frozen `ext02-selection-server-current-fixed-frozen` reproduces four actual requests in `/tmp/ext02-selection-server-current-fixed-reproduction-second.log`. The replacement has no tool round, so the existing round-1 settle hook adds no continuation. Exact expected count corrected to four; no product continuation, retry or deadline change. The first reproduction command addressed a nonexistent image (`...-reproduction.log`, exit125); it executed no tests.
- `/tmp/ext02-selection-server-complete-{owning,types,browser}.log`:170 PASS/types PASS/four real PASS. Final canonical refresh additionally reinstates a same-provider host choice after local operator override and updates settings only when canonical admission succeeds.
- `/tmp/ext02-selection-server-qualified-final-browser.log`: final Web build process received **SIGSEGV before scenarios**; cause undetermined, no browser pass inferred. A recovery command used the config blob rather than the image manifest and executed no replay. Rebuild `/tmp/ext02-selection-server-browser-rebuild.log` recovered the **same image manifest** `sha256:cde32a0ab9fd0e2a2789dbed55a548f9a77d488179caf00dff4f861d3e0a75c8`, frozen as `ext02-selection-server-qualified`. Unmodified replay `/tmp/ext02-selection-server-qualified-browser-replay.log`: **four real Chromium PASS, zero retries**. The failed attempt remains failed; no environmental explanation is asserted.

### Final qualification

`/tmp/ext02-selection-server-qualified-final.log`: **16 complete files170 PASS**. `/tmp/ext02-selection-server-qualified-final-types.log`: **workspace/parity PASS**. The frozen replay above separately proves four real browser cases. Nine exact source hashes match host/image (`/tmp/ext02-selection-server-source-{host,image}.log`): Core `agent/{events.ts,runtime.ts,runtime.test.ts}`, Server `runtime/{agent-selection-policy.ts,services.ts}`, Server `api/{extension-execution-http.test.ts,typescript-extensions-process.test.ts}`, Web `components/ChatView.tsx`, and `e2e/extension-execution-live.spec.ts`. No model quota, protected-read budget, deadline, forced click, artificial input or in-case retry changed.

```bash
make test TEST_ARGS='packages/core/src/agent/runtime.test.ts packages/core/src/agent/runtime-host-control.test.ts packages/core/src/agent/runtime-queue-delivery.test.ts packages/core/src/agent/runtime-prestart.test.ts packages/core/src/agent/runtime-settlement.test.ts packages/core/src/agent/runtime-progress.test.ts packages/core/src/agent/runtime-interaction-queue.test.ts packages/core/src/agent/provider-loadout.test.ts packages/core/src/agent/provider-request-options-flow.test.ts packages/core/src/agent/events.test.ts packages/core/src/agent/image-append.test.ts packages/core/src/extensions/host-selection.test.ts packages/core/src/extensions/host-control-ownership.test.ts packages/server/src/api/extension-execution-http.test.ts packages/server/src/api/typescript-extensions-process.test.ts packages/server/src/web-server.test.ts'
make typecheck
make test-e2e E2E_ARGS='e2e/extension-execution-live.spec.ts e2e/provider-settings.spec.ts -g "native package Settings (host-control|update-remove|release-notes)|real Vite → Express custom endpoint" --retries=0'
docker run --rm -e CI=true ext02-selection-server-qualified node .docker/run-e2e.mjs e2e/extension-execution-live.spec.ts e2e/provider-settings.spec.ts -g 'native package Settings (host-control|update-remove|release-notes)|real Vite → Express custom endpoint' --retries=0
```

Documentation validation first stopped at Git's copied-checkout ownership guard (`/tmp/ext02-selection-server-docs-first.log`), before link checks. Declaring only `/app` safe inside the disposable validation container corrected that harness setup; plugin trust/allowed-root policy is unchanged. Documentation/link (112 Markdown files/1,666 local links), whitespace,25-topic navigation and independent56-ID/seven-state/11-surface validation pass in `/tmp/ext02-selection-server-docs.log` and final `/tmp/ext02-selection-server-docs-final.log`. **Bounded Server-Web selection lot qualified; EXT-02 remains PARTIAL. Audit: IN PROGRESS — 20/56 closed (35.7%),36 open (20 PARTIAL, four ABSENT,12 TO BE DEFINED).** Other §45 families and unqualified combinations remain open; no blanket gap acceptance follows.

## 54. EXT-02 — Explicit admitted deferred declarations (2026-11-26)

User instruction: continue until verified EXT-02 closure. This continues already-approved tool selection, not permission to change other §45 powers. Base `82652688`, plus the13 inputs in `/tmp/ext02-deferred-source-{host,image}.log`; their exact hashes match frozen `ext02-deferred-final-qualified`. EXT-02 remains PARTIAL.

### Gap, minimum implementation and boundaries

Existing search/loadout tests covered model-initiated discovery and ordinary mode/exposure filtering; they did not cover extension-owned selection of admitted deferred declarations. Core `tools/tool-search.ts` now supplies passive `getAvailableTools()` and explicit `activateTools(names)` on the same native loadout. Static/cached dynamic candidates are admitted through existing selection/collision rules. No refresh/wait/connect occurs on reads or activation. Existing1,000-name activation cap, hidden exclusion, script-only exposure and codemode-only presentation remain authoritative. No synthetic tool-search result, activation metadata or branch journal entry is manufactured.

Main CLI and RPC resolve native availability/activation before physical declarations; prepared RPC loadouts are authoritative rather than merged with stale startup declarations. Idle RPC availability is distinct from active declarations without billing or preparation. Detached runtime uses its prepared loadout and activates explicit choices at mutation/turn boundaries. Server passive policy includes eligible deferred names and supplies host-only `supportsTools`; this flag is stripped from public state. An empty static catalogue is no longer mistaken for a model lacking tools. Actual no-tools models and chat-only policy still suppress declarations. Fresh ownership/trust/cancellation, public input/state bounds, transport admission and normal execution/accounting remain unchanged.

### Evidence separated by boundary

- Core `tools/tool-search.test.ts`: explicit activation of cached deferred metadata without dynamic wait, withdrawal, existing cap, unknown/hidden/script-only refusal, no forged discovery receipt and codemode-only/allowed-tool filtering. This cached-source unit evidence is not live MCP activation credit.
- Server `api/extension-execution-http.test.ts`: the existing selection journey now declares and actually executes `host_deferred` after model-tool selection; hidden/script-only names are not exposed. Added only the missing no-tools-model transition scenario, asserting empty subsequent physical declarations and public state.
- Main `extension-host-control-main.mjs`: the existing four-mode probe selects `deferred_stop`, subsequent physical requests declare only it, and real TTY stop executes it. Its separate fresh headless STOP process still uses the original admitted direct stop, without relying on a previous process's ephemeral selection. Both share one stop handler; rounds, traces, usage, interruption and cold provenance assertions are retained.
- RPC `extension-host-control-rpc.mjs`: existing emitted memory/durable and genuine installed RPC probe explicitly selects `selected_deferred` and checks the actual next physical declaration/model/thinking. No extra model call or live-account mode.
- Emitted Server direct-discovery probe selects `compiled_deferred` while idle, checks subsequent full-policy physical declarations and then proves a chat-only replacement removes them. Earlier seven physical requests/12 reported tokens, stop/reuse/cold restore still apply. Manifest/package discovery cases retain their original scope, not independent selection credit.
- Real browser host-control case selects `browser_deferred` while idle, checks owned state and visible canonical model without a fabricated run/client model POST, then executes ordinary sends/cold reload. Actual physical deferred execution is proved separately by HTTP/TTY, not inferred from browser metadata.

### Failed attempts retained

`/tmp/ext02-deferred-first.log`: four complete files44 PASS; types first PASS. `/tmp/ext02-deferred-hosts-first.log`:73 PASS/two headless Main probe FAIL; types PASS. Frozen `ext02-deferred-first-frozen` reproduces the print failure in `/tmp/ext02-deferred-print-reproduction-second.log`: marking the original stop tool deferred also changed the separate fresh STOP process, which had never selected it. It correctly lacked that declaration and reached the unchanged eight-round limit. The first reproduction command had a duplicate image-name parse and ran no tests (exit125). The fixture now distinguishes the actually selected deferred stop from that independent original direct-stop scenario; product execution policy, limits, deadlines and retries were not weakened.

`/tmp/ext02-deferred-qualified-first.log`:259 PASS/one emitted **package** subprocess FAIL, with no captured child diagnostic establishing its cause; do not infer a toolchain/environment cause. Same frozen `ext02-deferred-qualified` owner replay `/tmp/ext02-deferred-server-reproduction.log` gives three PASS; full unmodified15-file replay `/tmp/ext02-deferred-qualified-replay.log` gives260 PASS. The earlier failure stays failed. Subsequent idle RPC review corrected available-versus-active state and added its one focused zero-model regression case.

### Final qualification and commands

- `/tmp/ext02-deferred-final-owning.log`: **15 complete files261 PASS**.
- `/tmp/ext02-deferred-final-types.log`: **workspace/parity types PASS**.
- `/tmp/ext02-deferred-final-installed.log`: **four genuinely packed/installed outside-checkout PATH-bin PASS**,410 unselected (Main regular/fullscreen/JSON plus native RPC).
- `/tmp/ext02-deferred-final-browser.log`: **one real Chromium PASS, zero retries**. Earlier browser/installed passes are separate receipts, not replacements for failed attempts.
- Thirteen exact inputs match frozen source/image: Core `tools/{tool-search.ts,tool-search.test.ts}` and `agent/runtime.ts`; Server `runtime/agent-selection-policy.ts`, `api/{extension-execution-http.test.ts,typescript-extensions-process.test.ts}`; CLI `index.ts`, `rpc/{rpc-controller.ts,rpc-server.ts,rpc-host-control.test.ts}`, both `cli/fixtures/extension-host-control-{main,rpc}.mjs`; `e2e/extension-execution-live.spec.ts`.

```bash
make test TEST_ARGS='packages/core/src/tools/tool-search.test.ts packages/core/src/tools/codemode.test.ts packages/core/src/agent/runtime.test.ts packages/core/src/agent/runtime-host-control.test.ts packages/core/src/agent/runtime-queue-delivery.test.ts packages/core/src/extensions/host-selection.test.ts packages/core/src/extensions/host-control-ownership.test.ts packages/server/src/api/extension-execution-http.test.ts packages/server/src/api/typescript-extensions-process.test.ts packages/cli/src/cli/extension-execution-process.test.ts packages/cli/src/cli/extension-session-state-process.test.ts packages/cli/src/rpc/rpc-host-control.test.ts packages/cli/src/rpc/rpc-controller.test.ts packages/cli/src/rpc/rpc-server.test.ts packages/cli/src/commands/handler.test.ts'
make typecheck
make test TEST_ARGS='tests/functional-parity/installed-executable.test.ts -t "executes owned session messages and stop through the actual installed"'
make test-e2e E2E_ARGS='e2e/extension-execution-live.spec.ts -g "native package Settings host-control" --retries=0'
```

Documentation/local links, whitespace, navigation and independent56-ID/seven-state/11-surface checks are recorded separately in `/tmp/ext02-deferred-docs.log`. **EXT-02 PARTIAL; audit IN PROGRESS — 20/56 closed (35.7%),36 open.** Native script-only promotion, real MCP timing and other combinations are not implicitly certified or accepted exclusions.

## 55. EXT-02 — Closure gate and remaining authority decisions (2026-11-26)

The instruction to continue until closure creates a tracked objective, not a blanket grant for all unapproved §45 policy changes. Do not mark the objective complete or EXT-02 DONE merely because approved message/selection lots pass. Reconcile all ten families, deliver approved effects, and explicitly arbitrate the residuals below. Native equivalence is required, not foreign API spelling/ABI/store compatibility.

| Remaining scope | Pinned Pi / Pi Web | Current native consequence and proposed decision |
|---|---|---|
| Session/navigation/reload coupling | Pi command context controls new/fork/switch/tree/reload and idle waits. Pi Web `rpc-manager.ts:2783–2788` cancels new/fork/switch but supports tree/reload | Native CRUD/SDK/reload already exist; they are not uniform extension-owned active-host navigation. Authorize scoped native host coupling with generation/caller retirement; mirror actual host capabilities, never invent Web support from CLI-only Pi actions or grant global Server termination |
| Provider overlays and live catalogues | Pi registration may replace builtin models/base URL/OAuth/stream and takes effect after load without reload (`types.ts:1855–1930`) | Native aliases/virtual models work and active selection is qualified. Builtin guard and generation-based refresh remain. Full equivalent overlays/live refresh need explicit ownership/authentication/physical profile identity/restoration policy; removing the guard alone is not approved |
| Physical request/header/response/stream hooks | Pi `before_provider_request`, `before_provider_headers`, `after_provider_response`, `provider_stream_event` (`types.ts:1677–1683`) | Existing normalized hooks are not assembled authenticated transport interception. Authorize the exact observation/mutation scope, including whether assembled authentication headers may be read/changed; retain endpoint, credential-store, accounting and owner-lifetime constraints |
| Persistent display/editor/shortcuts | Pi exposes persistent renderer/editor/header/footer/theme/shortcut integration; Pi Web header/footer are no-ops and some editor/theme methods refuse/no-op | Native focused components are not persistent transcript or editor replacement. Authorize native Node/terminal display-only adapters and owned shortcuts/editor integration where applicable; browser remains inert, no plugin JS/React/DOM |
| Immediate MCP activation | Pi post-load registration connects immediately (`types.ts:1930–1952`) | Native registration is intentionally passive until an authorized prompt boundary. Authorize an explicit host-owned connect/refresh operation without a fake model turn; passive reads must remain passive and fresh roots/trust still apply |
| Rich message/image combinations | Pi `sendUserMessage` accepts text/image arrays (`types.ts:1790–1793`) | A's text subset is qualified, not a permanent exclusion. Authorize native rich/image sends with ordinary attachment/cost/admission limits and distinct user/custom provenance, not remote resource fetching from reads |
| Tool exposure and passive/lifecycle detail | Pi `_applyToolLoadout` accepts registered non-hidden tools, including codemode tools subject to loadout hooks (`agent-session.ts:1636–1708`); API supplies richer tool/settings/command/state queries | §54 preserves native script-only/codemode-only restrictions rather than silently promoting them. Decide explicit direct promotion versus a retained native boundary. Complete passive metadata/activity, input/shell/lifecycle and cross-host/content reconciliation before closure; prior registration or a similarly named hook is not evidence of the active-host effect |

Recommendations above are **not approvals or accepted gaps**. A single explicit approval of the remaining native equivalence scope can unblock subsequent bounded lots; retain session/owner/generation/caller scope, ordinary admission/limits and no credential/default writes, arbitrary browser code, raw global controller or global Server shutdown. Any intentional retained functional difference needs a dated explicit decision and cannot be hidden by the unchanged overall PARTIAL status. Current seven-state inventory remains20 DONE,20 PARTIAL,four ABSENT,12 TO BE DEFINED, zero BLOCKED/IN PROGRESS/GAP ACCEPTED item counts.

## 56. EXT-02 — Actual selected physical destination and preserved fallback (2026-11-26)

The goal continuation is not an answer to §55's authority questions. This lot stays inside approved provider/model selection: qualify a genuinely different configured synthetic destination, rather than infer provider switching from changing a model within Mock. Inspected base `fa4ae92a`; three changed inputs match frozen `ext02-physical-selection-qualified` in `/tmp/ext02-physical-selection-source-{host,image}.log`. Both pinned upstream HEADs were rechecked unchanged; no upstream runtime execution is claimed.

### Existing owner exposed two regressions

`api/virtual-model-http.test.ts` already proved native direct routing, isolated children and resuming an unloaded virtual route with physical accounting. Extending that same scenario first failed **before the added selection journey**, at its existing unloaded-router assertion (`/tmp/ext02-physical-selection-first.log`: seven PASS/one FAIL). Unmodified committed owner replay in `ext02-deferred-final-qualified` fails identically (`/tmp/ext02-physical-selection-committed-red.log`), while the option-A image `ext02-emitted-server-qualified` passes (`/tmp/ext02-physical-selection-option-a-baseline.log`). The original test file is byte-identical in both images: `d408c0cd8ae912842157e923608330732a0d58fcb959ef7927fe18a55b615afc` (`...-baseline-test-hashes.log`). This is a selection-composition regression, not a test assumption or inferred environmental cause.

Core `agent/runtime.ts` had re-resolved the run's logical provider merely because selection callbacks were configured. An unloaded alias must instead keep its already-admitted physical fallback unless an owned model choice actually overrides it. The first correction retains the admitted provider in ordinary turns and resolves a replacement only for explicit selection.

That let the new journey reach its actual physical response, but persistence still said `mock` instead of `physical` (`/tmp/ext02-physical-selection-second.log`, frozen `ext02-physical-selection-identity-red-frozen`). The shared loop's original provider was still the fallback when a physical response omitted its provider field. Explicit selected turns now supply their actual provider/model identity before journal/accounting, using the physical start identity and retaining any returned routed identity. Ordinary unselected behavior remains unchanged. No catalogue refresh, builtin override or header/payload interception power is added.

### Reused host evidence

- Actual authenticated HTTP owner: the harness configures its existing synthetic `physical` provider; an owned model tool receives only `context.hostControl.selection` and chooses it. The initial Mock is called once, the next actual provider operation reaches `physical/native`, the native session saves that choice, and the last message plus three reported tokens and physical usage metrics agree. The existing four-call router/fallback journey remains intact; the new operation makes five physical-provider calls overall. No real account, personal store or simulated/live switch.
- Existing compiled Core/Server direct-discovery process: after its original cold control witness, a separate native session uses an owned model tool to select configured `compiled-physical/native`. One initial Mock and one actual destination call, persisted provider/model, three tokens and one destination accounting request are asserted. Harness-only provider setup/transport stubbing is not extension credential enrollment. The original seven-request/12-token witness is unchanged, and manifest/package cases remain discovery evidence only. No packed installed Server claim.
- Real browser regression: the existing host-control case still selects while idle, performs normal native sends and cold-restores its model. It is not cross-provider wire/header evidence.

### Qualification

`/tmp/ext02-physical-selection-third.log`: four complete files42 PASS; types PASS. Final `/tmp/ext02-physical-selection-final-owning.log`: **20 complete files299 PASS**, including full prior selection/loadout/CLI/RPC owners, virtual-model owners and existing native shell/input owners. `/tmp/ext02-physical-selection-final-types.log`: **workspace/parity PASS**. `/tmp/ext02-physical-selection-final-browser.log`: **one real Chromium PASS, zero retries**. Three exact frozen inputs: Core `agent/runtime.ts`, Server `api/virtual-model-http.test.ts`, Server `api/typescript-extensions-process.test.ts`. No limits/deadlines/quotas or in-case retries changed.

```bash
make test TEST_ARGS='packages/core/src/tools/tool-search.test.ts packages/core/src/tools/codemode.test.ts packages/core/src/agent/runtime.test.ts packages/core/src/agent/runtime-host-control.test.ts packages/core/src/agent/runtime-queue-delivery.test.ts packages/core/src/extensions/host-selection.test.ts packages/core/src/extensions/host-control-ownership.test.ts packages/server/src/api/extension-execution-http.test.ts packages/server/src/api/typescript-extensions-process.test.ts packages/server/src/api/virtual-model-http.test.ts packages/core/src/providers/virtual-models.test.ts packages/cli/src/cli/extension-execution-process.test.ts packages/cli/src/cli/extension-session-state-process.test.ts packages/cli/src/rpc/rpc-host-control.test.ts packages/cli/src/rpc/rpc-controller.test.ts packages/cli/src/rpc/rpc-server.test.ts packages/cli/src/commands/handler.test.ts packages/core/src/tools/shell-command-runtime.test.ts packages/cli/src/cli/shell-controller.test.ts packages/cli/src/rpc/rpc-input.test.ts'
make typecheck
make test-e2e E2E_ARGS='e2e/extension-execution-live.spec.ts -g "native package Settings host-control" --retries=0'
```

Documentation/local links, whitespace, navigation and independent56-ID/seven-state/11-surface checks are recorded in `/tmp/ext02-physical-selection-docs.log`. **EXT-02 PARTIAL;20/56 closed (35.7%),36 open.** Approval, verified primitive, real host effect and qualified combination remain separate facts.

## 57. EXT-02 — Input, shell and passive-state reconciliation (2026-11-26)

Source-only boundary reconciliation on `fa4ae92a` plus §56; existing positive shell/input owners were rerun in §56, but that does not prove a new interception hook. No new product API or authority is introduced here. No §55 approval has been received.

| Effect | Pinned Pi | Actual native boundary / closure consequence |
|---|---|---|
| Input interception | `types.ts:1192–1208` supplies source/images/streaming behavior and continue/transform/handled results | Native `before:agent` transforms or vetoes model-start input, and `before:provider` transforms model context. Main `index.ts` dispatches `!`/slash commands before the model path. This is not an explicit source-aware input/image/handled preflight; command/shell ordering alone is not a parity gap because pinned Pi likewise handles interactive bash and extension commands before its input hook (§66). Before-provider inspection must not be advertised as a zero-model passive query |
| Interactive user shell | `types.ts:1174–1181,1487–1497` has a dedicated user-bash event with custom operations/full-result replacement | Main `cli/shell-controller.ts` calls Core `ShellCommandRuntime` directly after fresh trust. Model-tool hooks do not thereby intercept TTY `!`/`!!` execution. Existing shell tests prove trust, streaming, exclusion, cancellation and retention, not extension substitution |
| RPC user shell | Same dedicated upstream event is distinct from model tool calls | RPC `rpc-controller.ts` native `bash` explicitly invokes `extensionRegistry.executeTool('bash',...)`, so ordinary owned tool admission/input/output hooks can affect this path. Do not incorrectly claim all native user-shell paths bypass hooks, or equate those hooks with a full custom-operations executor |
| Server user shell | Do not infer every upstream CLI shell UI power as a Web requirement | Server `api/agent-routes.ts` starts `services.commandRuntime` after workspace/trust admission; `runtime/command-runtime.ts` aliases the shared Core shell runtime. A registered model tool and the separate authenticated user-shell route are not interchangeable extension effects |
| Tool execution/progress | Pi `types.ts:1115–1145` distinguishes start/update/end and nested parent correlation | Native owned tools, hosted execution, nested calls and bounded progress already have their own qualified owners. An inter-extension event bus or observer name alone does not certify a new process, user-input, nested-result or physical-stream interception boundary |
| Passive current-host information | Pi context/API has activity/pending state and richer effective tool/command/settings metadata | Native owned selection exposes provider/model/thinking plus active/available names. Public `ExtensionRegistry.getTools/getCommands` requires the live registry, which is not automatically granted through `ExtensionRuntimeContext`; constructing another registry is not querying this host. Journal CRUD and HTTP/SDK getters are not implicit permission to borrow global controllers, loopback admin credentials or start a model just to inspect state. Complete scoped passive/activity/metadata reconciliation before claiming full parity |

These distinctions refine the remaining §55 input/shell/lifecycle/passive work; they neither erase existing effects nor accept unsupported behavior as a permanent gap. The pending authority decisions remain pending, particularly assembled authentication headers. The tracked closure objective is active and must not be marked complete.

## 58. EXT-02 — Approved selection with ordinary queued images (2026-11-26)

Base `54599fea`. Existing image owners already covered ordinary prompt/tool preparation, static model changes, virtual routing, cancellation and cold history; selection owners covered actual provider/model changes with text. The missing combination was an ordinary image queued **before** an owned selection, then first appended **after** it. This lot extends existing scenarios, adds only one focused Core case, and changes no product code or authority. Extension-originated rich/image messages remain a separate §55 decision; A's text contract is not silently widened.

### Concrete effects and boundary classification

| Evidence | Effect actually qualified |
|---|---|
| Core `agent/image-append.test.ts` | A real registered model tool applies owned selection from a wide64-pixel destination to a small16-pixel destination while an ordinary follow-up image waits. Actual provider calls are one original/two selected, the first saved image stays64, the queued image is prepared16 at append, original raw bytes are absent from durable JSONL, and usage is30 tokens |
| Authenticated HTTP `api/virtual-model-http.test.ts` | Existing cross-provider journey now queues an ordinary image through `/api/agent/runs/:runId/queue` before selection. A synthetic configured destination gets the actual calls; saved/transport history retains64 while the new queued image becomes16. Existing router/fallback accounting remains four calls; selected continuation/follow-up make six overall physical calls, with six selected-session tokens |
| Native RPC `rpc/rpc-host-control.test.ts` | Existing owned model/thinking/tool scenario receives ordinary prompt/follow-up image frames. Actual next destination requests see user widths `[64]`, then `[64,16]`; saved images preserve those widths while chosen model, clamped thinking, tool subset, defaults and retained-handle cancellation remain asserted |
| Emitted CLI `cli/image-preparation-process.test.ts` | Existing real loopback TLS print/JSON/RPC image/tool/cold-restart owner is reused. RPC's model tool additionally selects the already-configured physical MiniMax destination from its virtual entry while returning its ordinary image result. The next real request no longer routes virtually; explicit restart selection routes again. All three physical requests and exact prepared2000-pixel image history remain; no speculative routing, real account or transport switch |

Core/source-RPC/HTTP/emitted CLI scopes remain distinct. Print/JSON cases protect their earlier ordinary image behavior, not a new non-RPC live-selection image journey. No genuine installed or browser image-selection effect is inferred. Synthetic resize limits use existing admission/preparation policies; ordinary image queueing is not an extension `send()` attachment grant. Earlier saved image bytes remain immutable across changes, as the existing image contract requires.

### Failed attempt, diagnosis and preserved authority

`/tmp/ext02-selected-images-first.log`: two complete files17 PASS. `/tmp/ext02-selected-images-http-first.log`: three files17 PASS/types first PASS. `/tmp/ext02-selected-images-rpc-first.log`: three files20 PASS/types second PASS. `/tmp/ext02-selected-images-qualified.log`: six files37 PASS **before** adding the emitted owned selection (ordinary emitted image regression only).

The added emitted RPC selection first failed (`/tmp/ext02-selected-images-emitted-first.log`:36 PASS/one FAIL, frozen `ext02-selected-images-emitted-first-frozen`; types third PASS). Its old driver ended stdin immediately after the prompt, correctly retiring host-control authority at EOF. The public tool result records `Cannot read properties of undefined (reading 'selection')`; the ordinary tool image was consequently absent, and unchanged native retries eventually reported transport failure. A frozen-product diagnostic run with only an earlier fixture-error assertion (`/tmp/ext02-selected-images-diagnostic.log`) independently exposes the resulting one-image versus two-image assertion. This is not evidence of a resize bug or a reason to relax EOF withdrawal.

The live-control RPC probe now writes its normal prompt while keeping stdin open, and closes only after the existing native `agent_settled` event. No new command/prompt, artificial key, retry, deadline extension or quota change; product EOF retirement is untouched and its existing controller owner still runs. The existing first-response fixture-error assertion is made earlier so synthetic transport failures are not obscured by missing final text. Both ordinary cold restart and live control remain exercised.

### Final qualification

`/tmp/ext02-selected-images-emitted-second.log`: **six complete files37 PASS**. `/tmp/ext02-selected-images-final-types.log`: **workspace/parity PASS**. Four exact input hashes match frozen `ext02-selected-images-qualified` (`/tmp/ext02-selected-images-source-{host,image}.log`): Core `agent/image-append.test.ts`, Server `api/virtual-model-http.test.ts`, CLI `rpc/rpc-host-control.test.ts`, CLI `cli/image-preparation-process.test.ts`. No new implementation, generated output or lockfile change.

```bash
make test TEST_ARGS='packages/cli/src/cli/image-preparation-process.test.ts packages/core/src/agent/image-append.test.ts packages/core/src/media/image-preparation.test.ts packages/cli/src/rpc/rpc-host-control.test.ts packages/server/src/api/virtual-model-http.test.ts packages/server/src/api/extension-execution-http.test.ts'
make typecheck
```

Documentation/local links, whitespace, navigation and independent56-ID/seven-state/11-surface validation are recorded in `/tmp/ext02-selected-images-docs.log`. **EXT-02 PARTIAL;20/56 closed (35.7%),36 open.** The outstanding §55 authority decisions have not been approved by a goal continuation; do not mark the closure objective complete.

## 59. EXT-02 — Selecting an already-admitted real MCP resource (2026-11-26)

Base `4b6ac277`. §54 had cached-dynamic unit evidence, not a real connected-peer selection journey. Extend the existing `api/mcp-content-http.test.ts` scenario rather than inventing an activation API or model turn merely to connect. All source/HTTP/stdio effects below remain inside previously approved selection and normal MCP admission; §55 immediate post-registration connection is still unapproved.

### Actual qualified effect

The existing trusted project/global extension fixtures still register real Node stdio peers passively, verify redacted inventory and reject file mutation of registered servers. The project peer's resource-read operation is configured deferred through its **protocol key** `resources/read`; the normalized model name is `mcp__projectdocs__read_mcp_resource`. Those names are not interchangeable configuration keys.

Before normal prompt preparation, an authenticated owned command reads passive selection with no explicit model. It returns accepted bounded state with the absent model key omitted, invokes no `prepareForPrompt`, creates no run and appends no message. The existing explicit normal `prepareForPrompt` then admits/connects the peers, and its retained-content operation continues to work.

A normal user run subsequently calls a real loaded model tool. That tool sees the ready resource operation as available but not active, applies a one-name owned tool selection (unknown name ignored), and the next actual provider declarations contain **only** that resource operation. Its next call reaches the admitted stdio peer and yields a session-owned retained audio reference; authenticated HTTP retrieves the exact disposable bytes. Three actual model operations complete the run. Existing reload/workspace stale-binding, retained-reference retirement, file precedence and independent trust-withdrawal checks remain. The host harness alone owns synthetic transport stubbing; the extension receives no raw runtime/connection or credential-store access.

### Absent-model regression and correction

`/tmp/ext02-cached-mcp-first.log`:12 PASS/one FAIL; frozen `ext02-cached-mcp-first-frozen`. Diagnostic runs `/tmp/ext02-cached-mcp-diagnostic.log` and `...-state-diagnostic.log` show the selector's read returned fixed `failed`, before tool activation. The producer included own `model:undefined` even though public state is strict own JSON. Core also overlaid an undefined run model on a host snapshot. The optional type does not authorize non-JSON values.

Core `agent/runtime.ts` now preserves a known host model when the run omitted it and omits the optional field when still unspecified; Server `runtime/agent-selection-policy.ts` also omits absent model data. Primitive exact-key/privacy/accessor/bounds validation is unchanged; no undefined/null/general-object tolerance is added. A focused idle-read assertion, with the corrected resource configuration key, independently fails against old product bytes in `/tmp/ext02-cached-mcp-default-model-red.log`, frozen `ext02-cached-mcp-default-model-red-frozen` (one PASS/one FAIL).

After the producer fix, `/tmp/ext02-cached-mcp-second.log` still records12 PASS/one FAIL because the initial fixture used the normalized model tool name instead of protocol `resources/read` for its exposure override. The accepted-state diagnostic shows the operation remained direct, correctly contradicting the deferred assertion. Correct only the fixture key; `/tmp/ext02-cached-mcp-third.log`: complete HTTP owner two PASS. No exposure policy, connection side effect, quota, timeout or retry was relaxed.

### Final receipts and boundaries

- `/tmp/ext02-cached-mcp-qualified-owning.log`: **15 complete files127 PASS**; final `/tmp/ext02-cached-mcp-final-owning.log` repeats **127 PASS**, additionally asserting the earlier reference still works before reload and both old/new references are withdrawn afterward. Full real registered-server/resource/session-host, selection/ownership/runtime/image owners and compiled Server/emitted image regressions run, not filtered replacements.
- `/tmp/ext02-cached-mcp-qualified-types.log` and final `/tmp/ext02-cached-mcp-final-types.log`: **workspace/parity types PASS**.
- `/tmp/ext02-cached-mcp-browser.log`: **one real Chromium regression PASS, zero retries**. It protects ordinary host-control/selection; it is not a browser MCP-selection witness.
- Three final source hashes match frozen `ext02-cached-mcp-final-qualified` (`/tmp/ext02-cached-mcp-source-{host,image}.log`): Core `agent/runtime.ts`, Server `runtime/agent-selection-policy.ts`, Server `api/mcp-content-http.test.ts`.

```bash
make test TEST_ARGS='packages/server/src/api/mcp-content-http.test.ts packages/server/src/api/extension-execution-http.test.ts packages/server/src/api/virtual-model-http.test.ts packages/server/src/api/typescript-extensions-process.test.ts packages/core/src/mcp/registered-servers.test.ts packages/core/src/mcp/resources.test.ts packages/core/src/mcp/session-host.test.ts packages/core/src/tools/tool-search.test.ts packages/core/src/extensions/host-selection.test.ts packages/core/src/extensions/host-control-ownership.test.ts packages/core/src/agent/runtime.test.ts packages/core/src/agent/runtime-host-control.test.ts packages/core/src/agent/image-append.test.ts packages/cli/src/rpc/rpc-host-control.test.ts packages/cli/src/cli/image-preparation-process.test.ts'
make typecheck
make test-e2e E2E_ARGS='e2e/extension-execution-live.spec.ts -g "native package Settings host-control" --retries=0'
```

No emitted/installed/browser MCP-selection effect is inferred from this source HTTP/real stdio witness, and no new immediate-activation authority follows. Documentation/local links, whitespace, navigation and independent56-ID/seven-state/11-surface validation are in `/tmp/ext02-cached-mcp-docs.log`. **EXT-02 PARTIAL;20/56 closed (35.7%),36 open.** The closure objective remains active, not complete; §55 decisions remain pending.

## 60. EXT-02 — Remaining native-equivalence approval (2026-11-27)

**Decision received, not a new request for arbitration.** After the assistant enumerated the eight remaining families and explicitly offered full authentication-header access/mutation (A, like Pi) versus expurgated-only data (B), the user answered **“comme Pi”**. This authorizes the eight remaining equivalent native effects, including **A: assembled authentication-header reading and mutation**, not just redacted observation. It is no blanket closure or accepted gap. Earlier §55/§57/§59 pending-decision statements are historical and superseded by this decision.

| Authorized family | Required native effect / retained safeguards |
|---|---|
| Active sessions | Owned navigation/compaction/reload/current-host coupling, respecting actual CLI/RPC/Web capability differences, command contexts and fresh admission; no global Server termination |
| Provider overlays/live catalogues | Reversible owned replacement and live publication, without credential/default writes or loss of physical profile/accounting identity |
| Physical transport | Request/header/response/stream hooks, including assembled authentication-header reading/mutation; trusted Node execution only, owner/caller/generation retirement and ordinary endpoint/admission/accounting rules |
| Persistent presentation/editor/shortcuts | Native display-only/terminal adapters and owned editor/key integration; browser inert DTOs, no arbitrary plugin JS/React/DOM or imported Pi components |
| MCP connection timing | Explicit scoped connect/refresh without a fake model run; passive registration/catalogue reads remain side-effect-free |
| Rich/image extension messages | Native attachment/admission/cost bounds and distinct user/custom provenance; no remote asset fetching from reads |
| Tool exposure | Explicit promotion of admitted codemode tools where host policy permits; unknown/hidden names and host `only`/allowlist/exclusion rules remain protected |
| Input/shell | Owned input transform/handled/veto and shell block/replacement at actual dispatch boundaries, not merely a renamed model hook |

Passive metadata/activity and lifecycle reconciliation also remain implementation/verification work, not reasons to ask again for these same eight permissions. APIs/imports/manifests/ABI remain native. No raw global runtime/controller, implicit credential/default storage mutation, arbitrary browser execution, quota/deadline bypass or global Server shutdown follows. Cancellation withdraws pending authority, not accepted work or arbitrary privileged Node external effects. Qualify bounded effects across their real hosts and preserve failed receipts; do not substitute helper acceptance for actual effect.

**EXT-02 PARTIAL; audit IN PROGRESS —20/56 closed (35.7%),36 open.** No new authority approval is needed for these listed families; genuinely additional scope still needs a decision. Implementation and evidence, not renewed arbitration, are the next steps.

## 61. EXT-02 — Explicit codemode declaration promotion (2026-11-27)

First bounded implementation under §60, based on `7a7f84b2` plus ten source/test inputs below. Existing coverage proved search keeps codemode script-only, admitted deferred activation, host-mode/allowlist filtering and ordinary execution; it did not prove **explicit owned selection** could promote a codemode tool like Pi. Extend existing scenarios, not a second executor or an automatic search-side permission.

Core `tools/tool-search.ts` now tracks explicit promotions separately from branch/search-loaded names. `getAvailableTools()` includes admitted codemode metadata; `activateTools(names)` may explicitly promote it. Search alone and restored search provenance still do not create direct codemode declarations. Withdrawal drops a cached promotion. The existing1,000-name activation cap is unchanged; an already-loaded script may be promoted at a full cap without admitting another new name. `codemode-only` final presentation, chat-only, hidden names, exclusions and ordinary tool execution/authentication/hooks/cancellation remain authoritative. Registration exposure is not rewritten and no forged search result or journal activation entry is manufactured.

Main/RPC/Server idle availability includes admitted non-hidden names, and actual prepared loadouts remain authoritative. Existing stop/declaration fixtures now use codemode exposure with their stable historical tool IDs (some IDs still contain `deferred`; that spelling does not define exposure). Real TTY stop executes the promoted tool. Source HTTP declares and executes both an admitted deferred and an explicitly promoted codemode tool after selection, while hidden names remain absent and the no-tools-model regression still strips declarations. The compiled Server direct-discovery and real browser selection owners independently verify the new exposure through their existing journeys.

### Receipts, including failed attempts

- `/tmp/ext02-codemode-red.log`, frozen `ext02-codemode-red-frozen`: nine PASS/two FAIL against unchanged earlier product bytes, reproducing unavailable codemode choices/direct declarations. Updated cases separately keep the pre-selection search-only assertions and protected host-only presentation.
- `/tmp/ext02-codemode-hosts-first.log`: four complete files39 PASS; types first PASS.
- `/tmp/ext02-codemode-qualified.log`: **15 complete files174 PASS**. `/tmp/ext02-codemode-installed.log`: **four genuinely packed/installed Main regular/fullscreen/JSON plus RPC PATH-bin PASS**,410 unselected. No installed Server distribution credit.
- `/tmp/ext02-codemode-qualified-types.log`: compiler **SIGSEGV during Web typecheck**, cause undetermined; the failed attempt remains failed. Unmodified frozen-image `/tmp/ext02-codemode-types-replay.log`: **workspace/parity PASS**.
- `/tmp/ext02-codemode-browser.log`: initial pre-selection resource reload returned sanitized HTTP500; cause undetermined, no selector credit from this attempt. Same immutable image manifest `sha256:077d8a8b86c5721f62584ad32f6f42066e8a9b40103bae97d30a7c52305fb59f`, frozen `ext02-codemode-qualified`, replays unchanged in `/tmp/ext02-codemode-browser-replay.log`: **one real Chromium PASS, zero retries**. No deadline/quota/forced-input/in-case retry adjustment; earlier failure is not retroactively a pass.

Ten exact inputs match frozen source/image (`/tmp/ext02-codemode-source-{host,image}.log`): Core `tools/{tool-search.ts,tool-search.test.ts}`; CLI `index.ts`, `rpc/rpc-server.ts`, both `cli/fixtures/extension-host-control-{main,rpc}.mjs`; Server `runtime/agent-selection-policy.ts`, `api/{extension-execution-http.test.ts,typescript-extensions-process.test.ts}`; `e2e/extension-execution-live.spec.ts`.

```bash
make test TEST_ARGS='packages/core/src/tools/tool-search.test.ts packages/core/src/tools/codemode.test.ts packages/core/src/agent/runtime.test.ts packages/core/src/agent/runtime-host-control.test.ts packages/core/src/extensions/host-selection.test.ts packages/core/src/extensions/host-control-ownership.test.ts packages/core/src/mcp/resources.test.ts packages/server/src/api/extension-execution-http.test.ts packages/server/src/api/typescript-extensions-process.test.ts packages/server/src/api/mcp-content-http.test.ts packages/cli/src/cli/extension-execution-process.test.ts packages/cli/src/cli/extension-session-state-process.test.ts packages/cli/src/rpc/rpc-controller.test.ts packages/cli/src/rpc/rpc-host-control.test.ts packages/cli/src/rpc/rpc-server.test.ts'
make typecheck
make test TEST_ARGS='tests/functional-parity/installed-executable.test.ts -t "executes owned session messages and stop through the actual installed"'
make test-e2e E2E_ARGS='e2e/extension-execution-live.spec.ts -g "native package Settings host-control" --retries=0'
docker run --rm ext02-codemode-qualified npm run typecheck
docker run --rm -e CI=true ext02-codemode-qualified node .docker/run-e2e.mjs e2e/extension-execution-live.spec.ts -g 'native package Settings host-control' --retries=0
```

Documentation/local links, whitespace, navigation and independent56-ID/seven-state/11-surface checks are recorded in `/tmp/ext02-codemode-docs.log`. **EXT-02 PARTIAL;20/56 closed (35.7%),36 open.** This effect is now implemented/qualified, not a certificate for all §60 effects. Continue their implementation without repeating the approved arbitration.

## 62. EXT-02 — Explicit owned MCP refresh without model work (2026-11-27)

Base `d17a9dbf`, under §60 approval. Existing owners covered passive registration, normal prompt-time connection and selection of already-admitted MCP tools; they did not prove **an owned explicit connect/refresh, including post-load registration, without model work**. Reuse those transports/scenarios, not another connection engine or a fabricated prompt.

### Contract and actual effects

Optional native `hostControl.refreshMcp({signal?})` uses immutable session/cwd, snapshotted callback, literal-true fresh authorization, fixed admission results and existing owner/generation/invocation/caller binding. Absent composition remains absent. Retained/mismatched controls cannot refresh. Normal CLI/RPC and explicitly configured runtime/normal Server compose ordinary `McpSessionHost.prepareForPrompt`; registration and passive state/catalogue reads never invoke it. CLI/RPC require enabled MCP hosting; no-tools/chat-only and runtime captured active delegation plus fresh policy restrictions remain authoritative. Normal root/trust/source/file-precedence/authentication/startup/status rules still apply. No peer config/target session/controller/global-default or credential-store capability is exposed.

`accepted` means normal refresh admission, **not successful connection of every source**. Native readiness/failure/timeouts remain separate. Accepted connections retain ordinary native session/host ownership, not invocation lifetime. Cancellation withdraws pending authority, not admitted connections or arbitrary privileged Node effects. No automatic hosting reenablement, quota/deadline change, remote asset fetch from reads or passive live-tool/activity API is added.

| Independent boundary | New physical witness |
|---|---|
| Core source | Primitive optional composition/callback capture/cancellation; registered command scope and invocation retirement; runtime no-run admission, fresh trust/policy and active chat-only refusal |
| Source HTTP + real stdio | Existing MCP content owner replaces harness-only preparation with an authenticated extension command; empty session/no run before and after refresh; real deferred resource execution, retained bytes and reload withdrawal remain |
| Emitted CLI | Existing print/JSON/regular/fullscreen probe uses an actual stdio peer. Both real TTYs explicitly refresh before the first model, observe `tools/list`, preserve zero model receipts, reject saved-trust refusal and retained refresh handles; model-tool refresh also executes |
| Emitted RPC | Existing memory/durable probe registers the peer **inside a post-start command**, explicitly refreshes, observes real `tools/list` and zero `agent_start`, then retains ordinary queue/stop/restart/accounting evidence. Resource owner additionally covers file/extension global/project peers and context-hook refresh across print/JSON/RPC |
| Emitted Server/Core | Direct-discovery authenticated compiled command connects the real peer with zero physical provider calls, no run/messages; existing subsequent selection/stop/token/cold-restoration assertions remain. Manifest/package discovery owners run too, not counted as separate refresh journeys |
| Genuine packed installed consumers | Regular/fullscreen/JSON Main plus durable RPC PATH-bin execute the updated probes outside the checkout. RPC includes actual post-load registration/zero-model refresh; no installed Server claim |
| Real Chromium | Existing host-control Settings journey loads native Server code, confirms missing peer log before refresh, dispatches the owned command through normal composer, observes actual stdio `tools/list`, zero client model POSTs and unchanged empty/no-run state before later selection/messages. Browser receives no plugin JS |

### Failed attempts and correction

- `/tmp/ext02-refresh-installed-first.log`: one PASS/three FAIL. Copied standalone Main harness resolved its repository-relative peer path as `/core/src/mcp/fixtures/resource-server.mjs` and failed with ENOENT before product execution. Frozen `ext02-refresh-installed-first-frozen`; `/tmp/ext02-refresh-installed-first-image.log`. Correct the test fixture by explicitly copying the synthetic peer into the outside-checkout consumer and passing its path; product roots/permissions are unchanged. `/tmp/ext02-refresh-installed-second.log` then four PASS; final qualification below includes the later updated RPC witness too.
- `/tmp/ext02-refresh-active-policy-red.log`:11 PASS/one FAIL; initial additional fixture incorrectly read `context` from `before:agent`, which has no such native field. Correct only that fixture to the existing context-bearing `before:agent:settle` hook.
- `/tmp/ext02-refresh-active-policy-red-second.log`: eight PASS/one FAIL with the corrected fixture: active chat-only operation returned **accepted** when the separately resolved current policy was full. Frozen `ext02-refresh-active-policy-red-frozen`, image `sha256:1785a471b347dde65feb3e8e08716f4670b58a81b85b3a1fe19a2a507bd16c88`. Runtime refresh now also checks captured active `delegationPolicy` chat-only/empty allowlist before preparation. Exact test hash `8b84740e4ceaae19feabafd89d3696886bcd1c82f06cb609d3c732c13b7c6cce` is unchanged in the final green owners; no policy or test expectation relaxation.

### Final qualification

- `/tmp/ext02-refresh-final-owning.log`: **17 complete files195 PASS**; `/tmp/ext02-refresh-final-types.log`: **workspace/parity PASS**.
- `/tmp/ext02-refresh-final-installed.log`: **four genuine installed consumers PASS**,410 unselected. `/tmp/ext02-refresh-final-browser.log`: **one real Chromium PASS, zero retries**. These run the same immutable `ext02-refresh-final-qualified` image as the final owners; `/tmp/ext02-refresh-final-image.log` records its identity.
- Sixteen exact source/test inputs match host/image (`/tmp/ext02-refresh-source-{host,image}.log`): Core `extensions/host-control.ts`, `agent/runtime.ts` and their three ownership/control tests; CLI `index.ts`, `rpc/{rpc-controller.ts,rpc-server.ts,rpc-host-control.test.ts}`, `cli/fixtures/{extension-host-control-main,extension-host-control-rpc,mcp-resources-probe}.mjs`; Server `api/{mcp-content-http,typescript-extensions-process}.test.ts`; real browser spec and installed executable owner. No generated output or lockfile edits.

```bash
make test TEST_ARGS='packages/core/src/mcp/session-host.test.ts packages/core/src/mcp/registered-servers.test.ts packages/core/src/mcp/resources.test.ts packages/core/src/agent/runtime.test.ts packages/core/src/agent/runtime-host-control.test.ts packages/core/src/extensions/host-control.test.ts packages/core/src/extensions/host-control-ownership.test.ts packages/core/src/extensions/host-selection.test.ts packages/cli/src/rpc/rpc-host-control.test.ts packages/cli/src/rpc/rpc-controller.test.ts packages/cli/src/rpc/rpc-server.test.ts packages/cli/src/cli/mcp-resources-process.test.ts packages/cli/src/cli/extension-execution-process.test.ts packages/cli/src/cli/extension-session-state-process.test.ts packages/server/src/api/mcp-content-http.test.ts packages/server/src/api/extension-execution-http.test.ts packages/server/src/api/typescript-extensions-process.test.ts'
make typecheck
docker run --rm -e CI=true ext02-refresh-final-qualified npm test -- tests/functional-parity/installed-executable.test.ts -t 'executes owned session messages and stop through the actual installed'
docker run --rm -e CI=true ext02-refresh-final-qualified node .docker/run-e2e.mjs e2e/extension-execution-live.spec.ts -g 'native package Settings host-control' --retries=0
```

Documentation/local links, whitespace, navigation and independent56-ID/seven-state/11-surface validation are recorded in `/tmp/ext02-refresh-docs.log`. This qualifies the approved explicit native MCP connection-timing effect, not arbitrary remote/OAuth peers, passive activity metadata or all remaining §45/§60 combinations. **EXT-02 PARTIAL;20/56 closed (35.7%),36 open.** Active session coupling, provider overlays/live catalogue, physical/auth-header/response/stream hooks, persistent rendering/editor/shortcuts, rich extension sends and uniform input/shell effects remain approved implementation/qualification work. Do not mark the closure objective complete or request these same approvals again.

## 63. EXT-02 — Rich custom journal/runtime/SDK foundation (2026-11-27)

Base `39968558`, within §60 rich/image approval. Existing image owners qualified ordinary user/tool images and selection, not custom-trigger image persistence/model delivery. Custom journal options rejected blocks and runtime explicitly rejected all custom-trigger blocks. Existing tool results already validated inert text/images; extract that same admission into `sessions/message-blocks.ts` rather than create another schema or media engine.

### Delivered boundary

`SessionManager.appendCustomMessage(id,type,content,{blocks?,display?,details?},admission?)` now copies/validates optional native text/image blocks before awaits. Unknown/accessor/executable/role/remote-URL fields refuse; data-backed PNG/JPEG/GIF/WebP use the existing tool-result shape. Shared64-block/4-MiB admission and existing1-MiB custom compatibility-text/2-MiB whole-custom-entry ceilings remain unchanged. Tool-result content/structured-data/aggregate limits are retained. Direct journal writes do not prepare images, call a model, fetch assets or create a run.

Schema2 custom entries add optional `blocks`; old text entries remain valid. Restore/copy validation admits inert blocks, and model projection retains the native custom-type/text marker plus blocks, never private details/state. `display:false` remains presentation-only. Runtime/SDK custom starts use ordinary selected/routed-model image preparation before their first native custom append; custom queued persistence uses the same path. Previously prepared history is not resized for later models. Outgoing image blocking removes custom images from model requests without rewriting the journal. No fabricated stored user entry, extra model turn, credential/default write, executable discovery or renderer grant.

The existing source image owner now proves real64-pixel preparation, actual provider input, custom provenance, cold restore, fork/clone, later-model byte conservation, blocking, no-model direct writes, argument isolation, private-details exclusion, accessor/unknown/remote-URL refusal and the unchanged custom-entry bound. Existing public-consumer declarations positively admit blocks and reject reasoning authority. Its separate outside-checkout **copied emitted Core** runtime exercises rich journal cold restore plus an actual SDK custom image prompt, with existing usage/custom-continuation counts unchanged. That consumer is not a genuine packed installation.

**Still open:** rich `hostControl.send` producers, native CLI/RPC/Server queue/JSON/rendering adapters, actual HTTP/browser/installed rich-message witnesses and remaining image/selection/cancellation combinations. The host message contract still rejects `blocks`; no silent acceptance or full family closure is claimed. CLI/Server process/HTTP tests below are regressions, not new rich-send witnesses.

### Receipts and failed attempts

- `/tmp/ext02-rich-custom-red.log`, frozen `ext02-rich-custom-red-frozen` (`/tmp/ext02-rich-custom-red-image.log`): new custom-image/direct-journal cases against prior product, **nine PASS/two FAIL**. The final source cases additionally cover copy/blocking; no retroactive identical-source claim.
- `/tmp/ext02-rich-custom-first.log`: **56 PASS/one FAIL** at the still-present runtime text-only guard. Remove only that now-superseded guard and validate custom input blocks instead. Frozen `ext02-rich-custom-initial-guard-frozen`.
- `/tmp/ext02-rich-custom-owning.log`: **277 PASS/one suite FAIL**, public-consumer test template parse error (extra interpolation parenthesis). `/tmp/ext02-rich-custom-second.log`: **83 PASS/one FAIL**, generated consumer script missing its image-object closing brace. Correct only those fixture delimiters. Frozen `ext02-rich-custom-test-parse-frozen` / `ext02-rich-custom-consumer-parse-frozen`; exact identities `/tmp/ext02-rich-custom-failed-images.log`. Neither attempt is counted green; production types passed separately.
- `/tmp/ext02-rich-custom-qualified.log`: **15 complete files299 PASS**. `/tmp/ext02-rich-custom-qualified-types.log`: **workspace/parity PASS**. Frozen `ext02-rich-custom-qualified`; image identity `/tmp/ext02-rich-custom-qualified-image.log`.
- Seven product/test hashes match host/image (`/tmp/ext02-rich-custom-source-{host,image}.log`): Core `sessions/{message-blocks.ts,session-manager.ts,session-context.ts}`, `agent/{runtime.ts,tool-result.ts,image-append.test.ts}`, `sdk/public-consumer.test.ts`. No generated output/lockfile changes. No new installed/browser credit.

```bash
make test TEST_ARGS='packages/core/src/agent/image-append.test.ts packages/core/src/agent/tool-results.test.ts packages/core/src/media/image-preparation.test.ts packages/core/src/sessions/session-active-entries.test.ts packages/core/src/sessions/session-navigation-contracts.test.ts packages/core/src/sessions/session-startup-copy.test.ts packages/core/src/sessions/summary-model-messages.test.ts packages/core/src/sessions/session-compaction-manual-admission.test.ts packages/core/src/sdk/execution-hooks.test.ts packages/core/src/sdk/public-consumer.test.ts packages/core/src/agent/runtime-host-control.test.ts packages/core/src/agent/runtime.test.ts packages/server/src/api/extension-execution-http.test.ts packages/server/src/api/typescript-extensions-process.test.ts packages/cli/src/cli/extension-execution-process.test.ts'
make typecheck
```

Documentation/local links, whitespace, navigation and independent56-ID/seven-state/11-surface validation are recorded in `/tmp/ext02-rich-custom-docs.log`. **EXT-02 PARTIAL;20/56 closed (35.7%),36 open.** This foundational lot is not completion of the rich-message family or the overall closure objective. Continue approved native host delivery and the other remaining §60 families without renewed arbitration.

## 64. EXT-02 — Native owned rich sends and physical image delivery (2026-11-27)

Base `6befb628`, under existing §60 approval. §63 supplied custom journal/SDK media, not host-owned sends. Existing regular/fullscreen/print/JSON/RPC/HTTP/compiled Server/installed/browser owners are extended in place; no foreign API or second image/provider engine.

### Native contract and delivered effects

`ExtensionHostMessage` adds optional owned text/image `blocks`. Admission copies before awaits, validates whole input <=4 MiB, non-block body/canonical text <=64 KiB and <=64 blocks, rejects unknown/accessor/role/reasoning/remote-URL authority, and freezes detached blocks. Text blocks become canonical hook/compatibility input; otherwise supplied content remains, with native `[Image]` for image-only input. Public `ownMessageBlocks`/`InputMessageBlock` reuse the same pure block admission, not execution authority. Existing custom-entry2-MiB/compatibility-text1-MiB limits, queue100, normal turn limits, provider/authentication/target/accounting and trust/root/caller/generation rules are retained.

Normal runtime/Server, Main and RPC retain images through idle user/custom, quiet custom, steering/follow-up and parked custom nextTurn paths. Preparation happens at first native append using the selected/routed physical model, not while parking a message. Prepared history is never resized for a later model. Quiet image context creates no fabricated user/run/model call. Main/RPC JSON custom records retain native custom provenance plus optional `blocks`; print/JSON positional slash prompts remain literal. Pending image-option admission cancels without append/model work. Idle Main publication rechecks exact session object/ID/cwd after preparation, rather than using a replacement session with the same ID.

| Independent boundary | Actual new witness |
|---|---|
| Core/source | Immutable rich admission/canonical text/image-only input, invalid/oversize/authority refusal; quiet/idle rich sends; pending cancellation with no run/message/model; ordinary plus extension user/custom queued images prepared for the subsequently selected16-pixel destination while initial64-pixel history stays unchanged |
| Source authenticated HTTP | Existing virtual/physical owner queues ordinary image plus real command-owned user/custom images before selection, physically receives selected images and persists custom bytes/provenance. Actual physical requests rise from prior4 to8; selected session authentic usage12, three stored users and one native custom entry |
| Emitted Main CLI | Existing print/JSON/regular/fullscreen probe declares synthetic vision metadata and sends rich quiet/user/custom/queued/nextTurn inputs; actual model callback checks image blocks. Real TTY zero-model quiet, trust/cancellation/reload/stop and cold native journal assertions remain; JSON custom pairs contain images |
| Emitted RPC | Existing memory/durable probes retain actual images through idle/quiet/user/custom/steer/follow-up, native JSON custom pairs and restart. Synthetic vision metadata is explicit; no real account mode |
| Emitted Server/Core | Existing direct-discovery authenticated commands reach actual synthetic vision model input for quiet/idle/queued/custom messages and cold image journal restoration, preserving prior selection/stop/physical identity/accounting counts. Manifest/package discovery regressions also run |
| Copied emitted public Core | Native rich declaration/runtime admission and genuine SDK custom image prompts run outside the checkout through both file and Node module-string entry forms; not a packed installation |
| Genuine installed Main/RPC | Four outside-checkout packed PATH-bin probes run their updated physical-image/journal/JSON assertions; no installed Server claim |
| Default real browser | Native command submits rich custom data to the ordinary text-only Mock model; actual provider hook verifies image omission/hint, no client fake model POST, unchanged user count and inert/cold response UI |
| Configured real browser | Existing OpenAI R/D owner already supplies an isolated configured Server, disposable encrypted fixture store and loopback native transport. It loads a native image command, dispatches it through composer/palette, captures actual Responses `input_image`/data URI/custom marker, observes only the original client model POST, and reads one native user plus custom image bytes from the persisted JSONL snapshot; cold UI retains both responses |

The two browser witnesses deliberately retain their real host preconditions. No provider-admission/security relaxation, extra headless slash dispatcher, arbitrary browser plugin execution, new inline terminal-image protocol or live-account test switch is added. Persistent custom rendering/editor/shortcut/detail/display integration and remaining lifecycle combinations are not certified by image transport.

### Worker string-input regression

The compiled Server `--input-type=module --eval` owner exposed actual image omission even though Main/source fixtures succeeded. `/tmp/ext02-rich-host-emitted-diagnostic.log` and `...-emitted-message-diagnostic.log` preserve the failed run/message; native diagnostics show an omission hint, not an image. `/tmp/ext02-rich-host-worker-bootstrap-diagnostic.log` independently captures Node `ERR_INPUT_TYPE_NOT_ALLOWED`: a file worker inherits the parent's string-input flag. `/tmp/ext02-rich-host-eval-red.log`, frozen `ext02-rich-host-eval-red-frozen`, reproduces `'text' !== 'image'` through the external copied Core consumer; the final identical eval case succeeds.

Image preparation now uses a fixed-native-entry import string only when Node string-input flags require it; ordinary file workers stay file workers. Caller flags are not cleared, URLs/code do not come from extensions/messages, and active2/waiting16/64-MiB/15-second worker bounds are unchanged. The bootstrap diagnostic with this fixed entry reaches the worker's normal response (`/tmp/ext02-rich-host-worker-string-diagnostic.log`). Initial build correction is recorded: `/tmp/ext02-rich-host-qualified-second.log` and `...-qualified-types.log` fail before tests with TS2339/TS7006 because the existing local `process` function shadowed global process; import Node `execArgv` explicitly, without unrelated renaming or flag suppression.

### Other failed attempts, retained as failures

- `/tmp/ext02-rich-host-red.log`, frozen `ext02-rich-host-red-frozen`: new idle rich-send case against prior product refuses rather than accepts (one FAIL/13 unselected).
- `/tmp/ext02-rich-host-first.log`:48 PASS/one FAIL; the new primitive fixture held **every** authorization and timed out on its second operation. Limit that fixture gate to its intended first call; no deadline change. `/tmp/ext02-rich-host-second.log`: five complete files50 PASS.
- `/tmp/ext02-rich-host-qualified-first.log`, frozen `ext02-rich-host-first-frozen`:165 PASS/two FAIL. Compiled Server failure is the worker bootstrap issue above; emitted JSON child SIGSEGV has **undetermined cause**. Same immutable-image CLI replay `/tmp/ext02-rich-host-cli-frozen-replay.log`: all nine PASS, not a retroactive success or an inferred environmental diagnosis.
- `/tmp/ext02-rich-host-browser-first.log`: attempted extension-only vision selection returned fixed refused; no image credit. `/tmp/ext02-rich-host-browser-second.log`: attempted generic credential-backed registration on the bare default test host returned HTTP503; no credit or production permission bypass. Keep normal Mock omission in that owner and extend the existing explicitly configured OpenAI/browser owner for positive transport instead.
- `/tmp/ext02-rich-host-types-final.log`: Web compiler SIGSEGV, cause undetermined; immutable `ext02-rich-host-final-qualified` replay `...-types-final-replay.log` passes. Earlier image/case receipts remain distinct from the final scope snapshot.
- `/tmp/ext02-rich-host-scope-owning.log`: Core build SIGSEGV **before tests**, cause undetermined. Same sixteen input hashes remain unchanged in the successful new invocation (`...-scope-failed-build-inputs.log`, `...-scope-replay-input-check.log`); no failed gate is counted green.
- `/tmp/ext02-rich-host-scope-installed.log`: setup Core compiler SIGSEGV,414 tests unexecuted. Same frozen-image `...-scope-installed-replay.log`: three PASS/regular TTY timeout at the unchanged5-second test limit, cause undetermined. Independent unchanged `...-scope-installed-replay-second.log`: four PASS; no forced keys, deadline/quota increase, in-case retry or erasure of either failed attempt.

### Final scope qualification

Frozen `ext02-rich-host-scope-qualified`, image ID `sha256:1545ee3bbce791d71d3b0396b9501f77452b2c1765516a9e89788edc08141541`:

- `/tmp/ext02-rich-host-scope-owning-replay.log`: **16 complete files168 PASS**.
- `/tmp/ext02-rich-host-scope-types.log`: **workspace/parity PASS**.
- `/tmp/ext02-rich-host-scope-installed-replay-second.log`: **four genuinely installed consumers PASS**,410 unselected; earlier failures remain above.
- `/tmp/ext02-rich-host-scope-browser-{default,vision}.log`: **two real Chromium PASS**, zero retries, distinct actual host/policy boundaries.
- Sixteen exact product/test hashes match source/image (`/tmp/ext02-rich-host-source-{host,image}.log`): Core `extensions/{host-control.ts,host-control.test.ts}`, `agent/{runtime.ts,image-append.test.ts}`, `index.ts`, `media/image-preparation.ts`, `sdk/public-consumer.test.ts`; CLI `index.ts`, `rpc/rpc-controller.ts`, `cli/json-output.ts`, both host-control fixtures; Server `api/{virtual-model-http,typescript-extensions-process}.test.ts`; both real browser owners. No lockfile/generated edits.

```bash
make test TEST_ARGS='packages/core/src/extensions/host-control.test.ts packages/core/src/extensions/host-control-ownership.test.ts packages/core/src/agent/image-append.test.ts packages/core/src/agent/runtime-host-control.test.ts packages/core/src/agent/runtime.test.ts packages/core/src/media/image-preparation.test.ts packages/core/src/sdk/public-consumer.test.ts packages/cli/src/cli/extension-execution-process.test.ts packages/cli/src/cli/json-output.test.ts packages/cli/src/cli/image-preparation-process.test.ts packages/cli/src/rpc/rpc-controller.test.ts packages/cli/src/rpc/rpc-host-control.test.ts packages/cli/src/rpc/rpc-server.test.ts packages/server/src/api/virtual-model-http.test.ts packages/server/src/api/extension-execution-http.test.ts packages/server/src/api/typescript-extensions-process.test.ts'
docker run --rm ext02-rich-host-scope-qualified npm run typecheck
docker run --rm -e CI=true ext02-rich-host-scope-qualified npm test -- tests/functional-parity/installed-executable.test.ts -t 'executes owned session messages and stop through the actual installed'
docker run --rm -e CI=true ext02-rich-host-scope-qualified node .docker/run-e2e.mjs e2e/extension-execution-live.spec.ts -g 'native package Settings host-control' --retries=0
docker run --rm -e CI=true ext02-rich-host-scope-qualified node .docker/run-e2e.mjs e2e/openai-live.spec.ts --retries=0
```

Documentation/local links, whitespace, navigation and independent56-ID/seven-state/11-surface checks are recorded in `/tmp/ext02-rich-host-docs.log`. **EXT-02 PARTIAL;20/56 closed (35.7%),36 open.** Approval is not blanket closure: active sessions/navigation/compaction/reload, provider overlays/live publication, physical request/auth-header/response/stream hooks, persistent rendering/editor/shortcuts, input/shell and passive metadata/lifecycle reconciliation still require implementation/qualification. Do not complete the tracked objective or ask again for §60 approval.

## 65. EXT-02 — Passive owned agent activity (2026-11-27)

Base `3cf8cd9b`. Existing owned selection exposed tool names/model/thinking, not actual current agent-idle or parked/native queue counts. Public journal data is not live host activity. Add a read-only child, not a runtime/controller reference, event simulator or new execution engine.

Public `createExtensionHostActivity` and optional `hostControl.activity.read({signal?})` return accepted frozen `{idle,steering,followUp,nextTurn}` or fixed refused/cancelled/failed. Immutable scope/callback capture, literal-true fresh authorization, exact own-JSON state (<=1 KiB), safe nonnegative bounded counts, caller/generation/invocation retirement and child/parent scope matching remain mandatory. Native adapters inspect cached maps/queue sizes only, never queued contents/images, model/provider constructors, discovery, MCP preparation, journal writes or queue mutations. The primitive's metadata-count validation does not increase native shared100-entry capacity.

`idle` is **agent** idle: no active/pending model admission/run. It says nothing about shell/UI/manual-compaction availability or navigation authority. Parked nextTurn may remain while idle; it is ephemeral, not a delivery/durability promise. No SDK facade auto-grant, new action, cross-session target, global controller or browser plugin code.

### Distinct effects and evidence

- Primitive and registry owners prove frozen detached/callback snapshots, false authorization, private-error/unknown/accessor/count refusal, cancellation/late rejection, actual registered command/tool generation retirement and retained handles. Normal runtime owner separately observes idle → actual held run with steering/quiet/future queues → settled idle with parked future count, without read-side policy/model work; fresh trust refusal remains.
- Existing real stdio/HTTP MCP owner reads selection plus activity on an empty session with `prepareForPrompt` spy untouched, no run/messages, then reads busy activity from the actual admitted resource-selection tool. It does not infer cached MCP readiness from a similarly named primitive.
- Existing emitted Main regular/fullscreen command reads idle plus parked image count before model admission; actual Main model tool reads busy steering/follow-up/nextTurn counts while it owns execution, without decoding parked images. Print/JSON keep their existing model-tool entry, not a slash dispatcher.
- Existing emitted memory/durable RPC reads idle/parked metadata, then busy counts while the synthetic provider is physically held and real queue operations are pending. Retained activity handles cancel; native message/usage/stop/restart assertions are unchanged.
- Existing emitted Server direct-discovery command reads actual idle/parked counts with zero physical requests before explicit MCP refresh and normal turns; manifest/package owners remain discovery regressions, not separate activity witnesses.
- Existing external copied emitted Core file/eval consumers independently check root runtime/declarations, frozen state, no construction-time callback and cancellation; they are not packed installations.
- Four genuinely packed installed Main regular/fullscreen/JSON plus durable RPC PATH-bin probes execute the strengthened actual activity assertions. The real native package Settings browser command verifies idle zero-queue activity before selection/model work; only inert command results reach Web.

### Receipts

`/tmp/ext02-activity-red.log`, frozen `ext02-activity-red-frozen` (`/tmp/ext02-activity-red-image.log`), reproduces absent activity against prior product: **one FAIL/nine unselected**, without model work. `/tmp/ext02-activity-first.log`: four complete files37 PASS. `/tmp/ext02-activity-hosts-first.log`: **12 complete files132 PASS**; `/tmp/ext02-activity-types-second.log`: **workspace/parity PASS**. `/tmp/ext02-activity-installed.log`: **four genuine installed PASS**,410 unselected. `/tmp/ext02-activity-browser.log`: **one real Chromium PASS**, zero retries. No deadline, quota, forced input or in-case retry change.

Fifteen source/test hashes match immutable `ext02-activity-qualified` (`/tmp/ext02-activity-source-{host,image}.log`, image identity `/tmp/ext02-activity-qualified-image.log`): Core `extensions/{host-activity.ts,host-activity.test.ts,host-control.ts,host-control-ownership.test.ts,index.ts}`, `agent/{runtime.ts,runtime-host-control.test.ts}`, `sdk/public-consumer.test.ts`; CLI `index.ts`, `rpc/rpc-controller.ts`, both host-control fixtures; Server `api/{mcp-content-http,typescript-extensions-process}.test.ts`; real package browser owner. No generated output or lockfile edits.

```bash
make test TEST_ARGS='packages/core/src/extensions/host-activity.test.ts packages/core/src/extensions/host-control.test.ts packages/core/src/extensions/host-control-ownership.test.ts packages/core/src/agent/runtime-host-control.test.ts packages/core/src/agent/runtime.test.ts packages/core/src/sdk/public-consumer.test.ts packages/cli/src/cli/extension-execution-process.test.ts packages/cli/src/rpc/rpc-controller.test.ts packages/cli/src/rpc/rpc-host-control.test.ts packages/cli/src/rpc/rpc-server.test.ts packages/server/src/api/mcp-content-http.test.ts packages/server/src/api/typescript-extensions-process.test.ts'
make typecheck
docker run --rm -e CI=true ext02-activity-qualified npm test -- tests/functional-parity/installed-executable.test.ts -t 'executes owned session messages and stop through the actual installed'
docker run --rm -e CI=true ext02-activity-qualified node .docker/run-e2e.mjs e2e/extension-execution-live.spec.ts -g 'native package Settings host-control' --retries=0
```

Documentation/local links, whitespace, navigation and independent56-ID/seven-state/11-surface validation are recorded in `/tmp/ext02-activity-docs.log`. **EXT-02 PARTIAL;20/56 closed (35.7%),36 open.** This qualifies bounded activity only, not full passive catalogue/command/flag metadata, session/navigation/compaction/reload, overlays/live provider publication, physical/auth-header/response/stream interception, persistent render/editor/shortcuts, input/shell or every remaining lifecycle combination. All §60 permissions remain approved; no renewed arbitration or blanket accepted gap.

## 66. EXT-02 — Owned Main/Web operator shell operations (2026-11-27)

Base `4561ed9e`. Existing model `before:tool` interception was not an operator `!`/`!!` custom-operations executor. This lot adds actual operator execution replacement through native APIs, not a foreign BashOperations ABI or a second shell engine. **RPC operator bash and source/image/handled input remain open.**

### Pinned order and bounded contract

Re-read pinned Pi `interactive-mode.ts:3537–3555,7234–7285`, `types.ts:1173–1182,1486–1500` and `agent-session.ts:2177–2278`: interactive bash dispatch precedes prompt input; extension commands precede input handlers; input handlers precede skill/template expansion, queues and model/auth checks. Pi supports custom bash operations or a complete result, not an inferred universal raw hook ahead of every CLI command. §57's earlier pre-dispatch wording is corrected, not accepted as a missing-effect waiver. Native source/image/handled preflight is still undelivered.

Public `before:shell` supplies immutable operator command/session/cwd/exclusion, fixed deadline signal/configured budget, scoped context and native `write(chunk,stream?)`. Awaited Node handlers may execute their own operations and return detached own-JSON `{result:{exitCode,output?}}` (<=4 MiB; exit0–255), or continue/cancel. First replacement wins. Errors/invalid data/cancellation never fall back to the original OS command. No replacement cwd/session/controller/accounting fields, credential-store/default writes, browser JS or global shutdown authority.

`interceptExtensionShell` captures registry generation **before** asynchronous native authorization, checks fresh admission before and after hooks, fences scope and handles unsubscribe during either authorization phase. Registry invocation sinks retire on return/unload/unsubscribe; late rejection is observed. Main checks actual current session/cwd/trust; normal Server checks session identity, canonical allowed root and fresh trust. `ShellCommandRuntime` snapshots its optional host callback and reuses its native redaction, head/tail capture, event bounds, full-output retention, command journal/exclusion and duration/exit paths. Custom operations consume the existing deadline, not a second timeout allowance; cancellation/expiry withdraw native publication, not already accepted privileged Node external effects. Print/JSON positional prompts remain literal. Model bash still uses tool hooks.

### Distinct effects

- Existing shared runtime coverage already owns ordinary execution, fragmented redaction, output retention, exclusion, cancellation and reloadable shell settings. Added tests prove an **actual alternate Node process/file effect** and streamed output while the original marker command never executes; fragmented synthetic secrets are redacted before events/files/journal, retained sinks reject, held callbacks/unsubscribe before and after authorization cancel, deadline expiry124 never falls back, and invalid/getter/private-error output fails closed.
- Actual authenticated HTTP discovers no model/MCP work: a loaded owner checks scoped idle activity, executes a different physical Node command/file effect, streams through native SSE and persists the original operator intent plus accepted replacement output in JSONL. That command caption is operator intent, not a claim that the original OS command ran.
- Actual emitted Main regular/fullscreen `!native-shell-probe` executes the owner-selected physical Node process with native output and zero model calls; cold journal restore retains one command. Existing print/JSON model-tool and durable RPC journeys are regressions only, **not new shell witnesses**.
- Actual emitted direct-discovery Server command invokes the shell HTTP route, performs a Node filesystem operation, streams/persists output/exclusion and keeps physical model requests zero before existing MCP/model work. Manifest/package cases remain regressions, not independent shell journeys.
- Copied external emitted Core file/eval consumers independently exercise public root runtime/declarations, explicit native shell composition and context/exclusion; they are not packed installations.
- Four genuinely packed installed probes PASS on replay; only regular/fullscreen assert this shell effect. Real Chromium types `!!native-shell-probe` through the native composer: actual Node-side filesystem effect, inert streamed script-shaped text, exit0, no browser execution and zero model POST. No mock API, forced click, retry/deadline/quota change or artificial input workaround.

### Receipts and preserved failures

`/tmp/ext02-shell-first.log` and `/tmp/ext02-shell-types-first.log` retain compile failure: missing `before:shell` in the exhaustive event map. `/tmp/ext02-shell-types-second.log` retains invalid context `signal`; `/tmp/ext02-shell-{hosts-first,types-third,hosts-second,types-fourth}.log` retain missing required `notify` context failures. Corrected actual contract fields, not compiler flags. Affected source patches are retained under `/tmp/ext02-shell-build-{first,second,third}-source`; these are source receipts, not falsely claimed executable images. `/tmp/ext02-shell-second.log`: two files28 PASS; `/tmp/ext02-shell-hosts-third.log`: six files52 PASS; intermediate `/tmp/ext02-shell-qualified-owning.log`: eight complete files59 PASS; `/tmp/ext02-shell-qualified-types.log`: workspace/parity PASS. Later exact regression `/tmp/ext02-shell-budget-red.log`, frozen `ext02-shell-budget-red-frozen` (`/tmp/ext02-shell-budget-red-image.log`), proves the old minimum1ms fallback still called the shell launcher after elapsed budget, before the timeout signal tick. No extra allowance is now created: explicit elapsed-budget exhaustion returns124 before launcher evaluation. Unchanged regression plus complete owners in `/tmp/ext02-shell-final-owning.log`: **eight files60 PASS**; `/tmp/ext02-shell-final-types.log`: workspace/parity PASS.

Final immutable `ext02-shell-final-qualified`, **`sha256:199f016799fb776cf04146350155c99e1b9bb23282982311d37a0b1dc421b453`**, has13 exact matching source/test inputs in `/tmp/ext02-shell-final-source-{host,image}.log`: Core registry/exports/shell hook/runtime/runtime tests/public consumer; Main entry/fixture; Server services/source HTTP/emitted fixture; real browser owner. No generated/lockfile edits. `/tmp/ext02-shell-final-browser.log`: **one real Chromium PASS**, zero retries; `/tmp/ext02-shell-final-installed.log`: **four genuine installed PASS**,410 unselected. Earlier browser green remains `/tmp/ext02-shell-browser.log`.

`/tmp/ext02-shell-installed.log` retains an unhandled **Vitest worker SIGSEGV during started state** (410 unselected; no completed selected cases), cause undetermined. Separate unchanged-manifest `/tmp/ext02-shell-installed-replay.log`: **four genuinely installed PASS**,410 unselected. Successful replay does not erase or diagnose the original failure. That failed/replay pair remains on original immutable `ext02-shell-qualified` (`sha256:b5ba41fe77940e6a0b7592c1af596fc683a00ba5ed5962c0b37810a9343ab249`), not retroactively attributed to the final deadline-corrected image.

```bash
make test TEST_ARGS='packages/core/src/tools/shell-command-runtime.test.ts packages/core/src/extensions/extension-registry.test.ts packages/core/src/sdk/public-consumer.test.ts packages/cli/src/cli/shell-controller.test.ts packages/cli/src/cli/extension-execution-process.test.ts packages/server/src/runtime/command-runtime.test.ts packages/server/src/api/extension-execution-http.test.ts packages/server/src/api/typescript-extensions-process.test.ts'
make typecheck
docker run --rm -e CI=true ext02-shell-final-qualified npm test -- tests/functional-parity/installed-executable.test.ts -t 'executes owned session messages and stop through the actual installed'
docker run --rm -e CI=true ext02-shell-final-qualified node .docker/run-e2e.mjs e2e/extension-execution-live.spec.ts -g 'native package Settings host-control' --retries=0
```

Documentation/local links, whitespace, navigation and independent56-ID/seven-state/11-surface validation are recorded in `/tmp/ext02-shell-docs.log`. **EXT-02 PARTIAL;20/56 closed (35.7%),36 open.** Session/navigation/compaction/reload, provider overlays/live publication, physical/auth-header/response/stream hooks, persistent render/editor/shortcuts, source/image/handled input, RPC operator shell, richer metadata and remaining lifecycle combinations stay open. All §60 choices remain approved; no new arbitration, blanket accepted gap or goal completion.

## 67. EXT-02 — Native RPC operator shell coupling (2026-11-27)

Base `4bd291b8`. Native RPC bash already used `ExtensionRegistry.executeTool` and the workspace executor, unlike Main/Web's shell runtime. Do not replace that pipeline or infer a custom executor from model-tool hooks alone. This lot composes the approved actual shell effect through that native path, without a new dispatcher or tool enablement.

### Host ownership and actual executor

`ExtensionRegistry.executeOperatorShell` explicitly marks an operator entry using a private weak map, propagated through tool and host-capability context copies. Guest arguments cannot manufacture it; ordinary model bash never implicitly runs operator hooks. Existing `before:tool` transformations/events remain, but original session/cwd/manager/trust/sink/exclusion and captured pending-admission signal are restored, not replaced by a hook context patch. Public declarations reject replacement-target fields. Existing RPC command-redaction policy remains; hooks see the admitted command the tool would actually execute.

Normal registered workspace bash invokes `interceptExtensionShell` using its existing canonical root/fresh trust, configured ceiling and admitted per-request timeout, native UTF-8 capture helper, formatting, command journal and complete-output path. First replacement performs awaited Node operations and streams through the existing correlated redacted RPC sink; invalid/cancelled output never falls back. Its private sink and contextual onProcessOutput alias both retire. The formatter owns truncation/duration/timed-out status; replacement output cannot inject target/store/accounting authority. Arbitrary alternate third-party bash tool implementations are not independently certified native workspace executors by these receipts.

RPC captures session/context/generation **before** temporary-output filesystem awaits. EOF/navigation/abort retires pending operator/tool-hook admission, including async native authorization, but does not transfer that admission signal to an already accepted OS process. Explicit abort_bash retains normal physical run cancellation. Pending owner-unsubscribe cancellation becomes normal130/cancelled output rather than an unrelated protocol failure. Accepted privileged Node external effects remain outside rollback/hard-preemption guarantees. No credential/default writes, browser plugin code, raw global controller or print/JSON shell dispatch.

### Focused gaps and distinct evidence

- Existing workspace/tool tests already cover trust, native bash streaming/context, truncation/private retained path and ordinary model execution. Added cases prove a real replacement filesystem effect and stream with tool-input transformation, original operator scope/exclusion/trust/sink despite hostile context patches, ordinary model bash not intercepted, rejected trust escalation, unsubscribe/deadline cancellation, independently cancelled admission, and an already accepted **actual Node process finishing normally after admission retirement**. Native capture reuses the existing bounded UTF-8 tail implementation, not an unbounded transcript.
- Existing real emitted memory/durable RPC probes now begin with a held native bash and actual stdin EOF: cancelled130, no original/custom physical marker and no model work. A fresh process then executes an alternate physical Node command/file effect through before:tool → before:shell, checks originating response/chunk ID and output, rejects retained write/contextual-sink calls, and cancels a second held operator by hook unsubscribe without aborting the RPC controller. Native cold restart restores two command records (completed replacement plus cancelled pending command) only in durable mode; user/custom/usage witnesses remain unchanged.
- Copied emitted Core external file/eval consumers separately exercise public operator declaration/runtime composition and native workspace command persistence. They are not packed installations.
- Four genuine installed PATH-bin probes PASS: durable RPC is the new installed operator/EOF/unsubscribe/cold-journal witness; Main regular/fullscreen remain actual Main shell witnesses, JSON is a regression. Real Chromium is an actual Main/Web shell and scoped-context regression, **not** a browser RPC test. Source authenticated HTTP/ownership/run tests remain independent.

### Failures and exact receipts

`/tmp/ext02-shell-rpc-first.log`: **69 PASS/one FAIL**, frozen `ext02-shell-rpc-first-frozen` (`sha256:9f745f75640f21563a24040196141a187a6c65787d9c926f0e95caacd1ba00ac`). The synthetic timeout fixture incorrectly configured a30ms ceiling below the native1s configuration minimum; product correctly rejected it before execution. Fixed fixture uses admitted1s ceiling and the existing per-request0.03s timeout, preserving the tested30ms budget; no product limit or test deadline relaxation. `/tmp/ext02-shell-rpc-second.log`: eight files113 PASS.

`/tmp/ext02-shell-rpc-qualified.log`: **134 PASS/one FAIL**; frozen `ext02-shell-rpc-qualified-first-frozen` (`sha256:4785226ce1b80300baf45206953f73e5d3a69769d466cd31d955a5fb683b7382`). Main regular child exited with numeric **signal11**, no captured output, before the first editor-ready witness. Cause undetermined. Separate unchanged-image `/tmp/ext02-shell-rpc-qualified-first-replay.log`: all nine complete emitted CLI cases PASS. This neither erases nor diagnoses the failure.

Final `/tmp/ext02-shell-rpc-final-owning.log`: **11 complete files137 PASS**; `/tmp/ext02-shell-rpc-final-types.log`: **workspace/parity PASS**; `/tmp/ext02-shell-rpc-final-installed.log`: **four genuine installed PASS**,410 unselected; `/tmp/ext02-shell-rpc-final-browser.log`: **one real Chromium PASS**, zero retries. Immutable `ext02-shell-rpc-final-qualified`, **`sha256:d7a471ea74999cc78f3d251788f0137e19d8571232540145906b5d4303dd4c02`**. Seven matching changed inputs are recorded in `/tmp/ext02-shell-rpc-source-{host,image}.log`: Core registry/public consumer/workspace tools/tests/native process helper; RPC controller and actual RPC fixture. No generated/lockfile edits.

```bash
make test TEST_ARGS='packages/core/src/tools/workspace-tools.test.ts packages/core/src/tools/process-execution.test.ts packages/core/src/tools/shell-command-runtime.test.ts packages/core/src/extensions/extension-registry.test.ts packages/core/src/extensions/host-control-ownership.test.ts packages/core/src/sdk/public-consumer.test.ts packages/cli/src/rpc/rpc-controller.test.ts packages/cli/src/rpc/rpc-host-control.test.ts packages/cli/src/rpc/rpc-server.test.ts packages/cli/src/cli/extension-execution-process.test.ts packages/server/src/api/extension-execution-http.test.ts'
make typecheck
docker run --rm -e CI=true ext02-shell-rpc-final-qualified npm test -- tests/functional-parity/installed-executable.test.ts -t 'executes owned session messages and stop through the actual installed'
docker run --rm -e CI=true ext02-shell-rpc-final-qualified node .docker/run-e2e.mjs e2e/extension-execution-live.spec.ts -g 'native package Settings host-control' --retries=0
```

Documentation/local links, whitespace, navigation and independent56-ID/seven-state/11-surface validation are recorded in `/tmp/ext02-shell-rpc-docs.log`. **EXT-02 PARTIAL;20/56 closed (35.7%),36 open.** Source/image/handled input preflight, active session/navigation/compaction/reload, overlays/live provider publication, physical/auth-header/response/stream hooks, persistent render/editor/shortcuts, richer metadata and remaining lifecycle/cross-host combinations prevent closure. All §60 permissions remain approved; no renewed arbitration, blanket accepted gap or goal completion.

## 68. EXT-02 — Source-aware user-input preflight and fixed closure backlog (2026-11-27)

Base `45c4552a`. The user correctly rejected repeated lot-level stops as completion. A passed lot is not the stopping condition: finish the finite §45/§60 effects and qualified host combinations, then perform one complete closure audit. No new approval is needed and no requirement is waived by leaving the macro criterion PARTIAL.

### Actual input contract and adapters

`before:input`/public `processExtensionInput` receive frozen session/canonical cwd/source, optional steer/followUp delivery, signal, scoped context and detached `{content,blocks?}`. Native sources are terminal/print/json/rpc/server/sdk/extension, never guest-supplied target authority. Ordered handlers explicitly replace full text/image input, handle without a model/run/user append, or continue; first handled stops later callbacks. Unknown/role/controller/target fields, accessors and executable result data fail closed. Active-hook own-data bounds are32 MiB total/4 MiB content/64 blocks; no-handler input is transparent. Ordinary request/frame/file/media/model limits remain authoritative after transformation. No decoding, URL fetch, model/discovery/MCP or credential-store/default write occurs merely to fold input.

Generation/scope/context and input values are captured before asynchronous native authorization; fresh authorization is checked again after handlers. Unsubscribe/unload/caller/EOF/stop retires pending publication even when Node ignores cancellation; late errors are observed. Already accepted Node external effects are not rolled back. Custom starts/quiet messages/continuations bypass this user boundary.

- Main regular/fullscreen/print/JSON: native command/shell dispatch remains first, eligible skill/template expansion follows input preflight, and transformed content is not redispatched as a command. Real user/model-tool extension sends and live terminal queue admission preserve source, images, current conversation fences and ordinary append-time selection. Print/JSON positional slash text stays literal. Input Ctrl+C owns its pending preflight without becoming a fake model run.
- RPC: prompt/steer/follow_up use the same preflight before expansion/model validation/before:agent/queue admission. Existing extension commands dispatch first. Handled replies report disposition handled; actual transformed user requests and extension-originated sends keep their source. Rich names/metadata survive raw-image validation and native preparation rather than being lost in an image DTO round trip. Custom provenance and old user/usage counts remain.
- Runtime-owned user sends: input is folded before resolving an idle model policy; handled sends are accepted consumption without resolving/calling a model or consuming parked nextTurn data. Custom sends retain their separate path. Ordinary lower-level Core start/enqueue are already-admitted execution APIs, not a new input dispatcher.
- HTTP/Web: `/runs` consumes handled input as200 `{handled:true,session,workspace}` with no run, versus normal202; image/text replacements are revalidated before ordinary append. Existing ingress credential initialization and explicit session-setting persistence remain distinct unchanged behavior. `/runs/:id/queue` handles without enqueueing and returns the actual unchanged run snapshot plus inputHandled, preserving its captured run across awaits. Web discriminates under existing view ownership, clears consumed draft/attachments and invents no user/assistant/run or browser plugin execution.
- SDK: new submit reports handled/started/queued with actual snapshots only; initial prompt options retain ordinary policy, queued submit accepts blocks only. Legacy prompt/promptAndWait retain their actual-run result and reject a consumed input with code AGENT_INPUT_HANDLED. Synchronous steer/followUp remain low-level queue APIs. Factory/read operations still acquire no implicit registry/controller/provider/MCP authority.

### Distinct qualified witnesses

Existing normalized hook tests did not cover this pre-model source/image/handled boundary. Added primitive cases cover ordered detached transforms/handled, frozen input/images, own-data/authority/getter refusal, unsubscribe while authorizing, ignored callbacks/caller withdrawal and transparent no-handler limits. Actual runtime owner proves handled extension sends resolve no model policy/run/user; SDK owner proves handled and live-queue dispositions, then an actual transformed request.

Source authenticated HTTP separately proves zero model/MCP/run/user on handled input, later transformed text/image obeying normal Mock omission policy, and handled steer while the real provider is held without another user append. Actual emitted Main regular/fullscreen plus print/JSON consume a first handled input, transform INITIAL with a supported image before actual provider/tool execution, preserve original users/custom/usage and cold restore, and retain literal headless dispatch. Actual emitted memory/durable RPC consumes idle and steering input, transforms supported BLOCK images, preserves names through custom/user preparation and retains native stop/restart/usage. Actual emitted Server separately consumes handled HTTP without model/run/user before existing control journeys and transforms an extension user input before physical execution; manifest/package controls are not falsely counted as independent input journeys.

Copied emitted Core file/eval consumers independently exercise public declarations, frozen source, submit handled/no-run and actual transformed execution. The reused public SDK prestart fixture additionally proves unchanged durable bytes/no events/provider calls on handled input followed by a real transformed run, in both the emitted owning process and a **genuine packed installed Core/SDK consumer**. Four other genuinely installed PATH-bin probes exercise actual regular/fullscreen/JSON/durable RPC input effects. Real Chromium types a consumed user input through the actual composer/API200 branch, observes no user/assistant/run, then continues native shell/control/image work. Its one client `/runs` POST is the explicit handled preflight, not a provider call or fabricated run; later native command sends still add no client model POST. No artificial input workaround, forced click, in-case retry, quota/deadline or worker-flag relaxation.

### Exact receipts

`/tmp/ext02-input-{first,types-first}.log` retain a build-only type failure: existing imageBlocks declared the broader MessageContentBlock[] although it creates image blocks only. Narrowed that annotation, not admission validation. Affected source patches/hashes are retained under `/tmp/ext02-input-build-first-source`; no executable image is claimed for that failed build. `/tmp/ext02-input-second.log`: eight complete files98 PASS. `/tmp/ext02-input-hosts-{first,second}.log`: thirteen files134 PASS. Final `/tmp/ext02-input-final-owning.log`: **14 complete files136 PASS**; `/tmp/ext02-input-final-types.log`: **workspace/parity PASS**.

Immutable `ext02-input-final-qualified`, **`sha256:603e45553baea84b1373bc7613b64af1321b9eaf17f5dadc15557f4eb23c108a`**, has23 matching production/test/fixture inputs in `/tmp/ext02-input-final-source-{host,image}.log`. `/tmp/ext02-input-final-installed.log`: **five genuine installed PASS**,409 unselected (four Main/RPC plus reused Core/SDK prestart input/declaration consumer). `/tmp/ext02-input-final-browser.log`: **one real Chromium PASS**,zero retries. Earlier four-installed/browser green receipts remain in `/tmp/ext02-input-{installed,browser}.log`; no failed receipt was erased. No generated or lockfile edits.

```bash
make test TEST_ARGS='packages/core/src/extensions/input-hooks.test.ts packages/core/src/extensions/extension-registry.test.ts packages/core/src/extensions/host-control-ownership.test.ts packages/core/src/agent/runtime-host-control.test.ts packages/core/src/agent/prestart-process.test.ts packages/core/src/sdk/execution-hooks.test.ts packages/core/src/sdk/public-consumer.test.ts packages/cli/src/rpc/rpc-host-control.test.ts packages/cli/src/rpc/rpc-controller.test.ts packages/cli/src/rpc/rpc-server.test.ts packages/cli/src/cli/extension-execution-process.test.ts packages/server/src/api/extension-execution-http.test.ts packages/server/src/api/typescript-extensions-process.test.ts packages/server/src/api/interaction-queue-http.test.ts'
make typecheck
docker run --rm -e CI=true ext02-input-final-qualified npm test -- tests/functional-parity/installed-executable.test.ts -t 'executes owned session messages and stop through the actual installed|reserves installed Core startup and withdraws SDK pending prompts'
docker run --rm -e CI=true ext02-input-final-qualified node .docker/run-e2e.mjs e2e/extension-execution-live.spec.ts -g 'native package Settings host-control' --retries=0
```

### Finite remaining closure checklist — not another permission round

These are subdivisions of existing EXT-02, not new IDs, rolling requirements or accepted exclusions. Previously delivered messages/rich content/selection/tools/MCP/activity/input/shell receipts remain valid unless a concrete regression invalidates them. Do not stop merely because another subdivision is committed.

| Remaining effect | Concrete closure requirement |
|---|---|
| Active sessions and lifecycle | Native scoped current-host new/fork/switch/tree/compaction/reload/idle operations where pinned Pi/Pi Web actually support them; actual host/session change, cancellation, durable history and generation retirement. Do not invent Web actions where pinned Web cancels them |
| Provider/auth combinations | §69 delivers generic owned builtin overlays, late publication/removal, exact native-base restoration and actual native model selection/output. Complete the original OAuth registration/live authentication combinations with physical transport qualification; generic Mock receipts do not certify every client/profile |
| Physical transport | Actual assembled payload/auth-header read/mutation, response and parsed-stream hooks through ordinary selected transports, owner/caller withdrawal and authentic physical identity/accounting; normalized input/provider hooks are insufficient |
| Persistent rendering/editor/shortcuts | Owned Node/terminal transcript/tool/entry/Markdown display-only rendering, persistent header/footer/editor/theme/shortcuts where applicable; inert Server/Web adaptation and upstream-supported no-ops/refusals, never browser plugin JS/React/DOM |
| Rich passive metadata | Current admitted tool descriptors/parameters, commands/options/settings/context information, detached bounded cache-only queries; no discovery, factory/package code, provider/MCP preparation or mutation from a read |
| Final cross-host audit | Map every §45 family and applicable Main/print/JSON/RPC/HTTP/emitted/SDK/installed/browser combination to exact independent evidence; test new authority retirement, preserve failures, recompute all56 IDs/11 surfaces and only then close EXT-02/update the tracked objective |

Documentation/local links, whitespace, navigation and independent56-ID/seven-state/11-surface validation are recorded in `/tmp/ext02-input-docs.log`. **EXT-02 PARTIAL;20/56 closed (35.7%),36 open.** This is an execution checkpoint, not task completion. The approved remaining checklist must be executed without asking the user to repeat “continue” or approve §60 again.

## 69. EXT-02 — Registry-local provider overlays and live native publication (2026-11-27)

Base `dc3d36f5`. This generic provider delivery is another internal step toward the fixed §68 closure gate, not a whole-task stop or an OAuth/wire certification. Global **20 DONE,20 PARTIAL,4 ABSENT,12 TO BE DEFINED;20/56 closed (35.7%),36 open** remains unchanged. All §60 permissions remain approved.

### Native authority and effects

`registerProvider` returns an exact idempotent disposer. Explicit `{overlay:true}` permits registry-local builtin replacements/owned shadow layers; the process-wide builtin factory remains protected. Ordinary registrations retain reserved-name/duplicate guards. Public `bindExtensionProviderHost` explicitly composes native base instances, registry, native config callback and owner signal. It observes active registration, never a read. Surviving definitions receive fresh constructions/leases; removing the last layer restores the exact **current native base**, including an ordinary explicit credential/configuration replacement. A new grant cannot revive an earlier captured admission, even for the identical singleton or another active alias. Borrowed native bases never become extension-owned transports merely because a factory returns them. Generation/caller-host lease guards precede native model dispatch and recheck after awaited hooks. An already accepted physical stream still completes; a new request through the retired contribution does not.

Registration construction failure rolls back its row; failed restoration/base refresh leaves the slot unavailable, not a silent physical fallback. Owner unload withdraws contribution publication before a non-cooperative asynchronous factory cleanup. Callback metadata is detached/validated at construction, with at most500 published rows and500 cached IDs; passive catalogue/API reads invoke no package getters, constructors or discovery. Native model setters update selected-ID publication. Weak captured data remains available for already accepted in-flight accounting after retirement. Own API-map lookup rejects inherited prototype entries. Cached declarations confer no authentication, original-profile identity or private SDK-group scope. Neither registration nor catalogue reads write credentials/defaults; privileged Node effects or mutations of borrowed objects are not sandboxed/rolled back.

Actual Main and RPC configured maps are bound, not just global alias routers. Main executable reload retains the selected registration by **map identity**, not its potentially builtin transport label. RPC couples its current configured instance and selection/cache revision. Server separates native credential/base instances from overlay instances, reconciles explicit native authentication/configuration replacements and invalidates owned model publication. HTTP model projections use credential redaction. Opening Web's ordinary model input rereads the workspace-sequenced inert catalogue; no plugin JS/React/DOM runs in the browser.

The SDK's existing config/instance bindings stay fixed: borrowing a registry does not invoke its provider factory or promote facade config scopes. Explicit new `{kind:'host',name,providers:ReadonlyMap}` borrows a caller-composed live graph, admits only name, and resolves it during active model admission. Factory/reads/handled input never access it. It grants no executable loader, provider/OAuth/discovery service, global controller, extra profile scope or ownership over caller bindings/providers. Source and copied/installed SDK owners verify actual live replacement and exact restoration while the old borrowed-instance facade remains unchanged.

### Executed boundaries — do not merge them

- Core primitive: local builtin isolation from another registry/global factory; explicit opt-in, shadow restoration with fresh instances, stale disposer refusal, ordinary native-base replacement/failing unavailable slot, private callback-free metadata and selected-ID update, ignored asynchronous unload cleanup, pending-hook dispatch withdrawal versus accepted-stream completion, host cancellation and constructor rollback.
- Main emitted regular/fullscreen/print/JSON: reused real operator/model/control journeys remain intact; an additional ordinary native input registers a builtin overlay before model admission, reaches its actual transport callback, emits MAIN_NATIVE_OVERLAY, removes it and cold-restores its one additional real user/2 tokens. TTY explicitly selects the published model through its already approved input-context host selection (full existing journal18 tokens); print/JSON use a separate2-token session with literal prompts and normal explicit model/session argv, not a headless dispatcher or extension navigation claim.
- RPC emitted memory/durable: reused shell/control/queues/restart, then a separate actual RPC conversation publishes during native input, emits RPC_NATIVE_OVERLAY and makes its next prompt through the restored native base. Exact source/session receipts, no settings writes, clean EOF; this is distinct from controller helper tests.
- Source authenticated HTTP: current catalogue includes the late model without running package getters, redacts the synthetic key in its title, makes an actual normal agent request through that owned provider, restores the exact original native instance and retains providers.json/provider-secrets.enc bytes plus zero configuration writes.
- Actual emitted Server/Core direct-discovery process: loaded native provider.mjs command publishes, authenticated model GET exposes compiled-overlay, actual `/runs` reaches COMPILED_PROVIDER_TRANSPORT, and removal restores the exact original instance/catalogue. Existing manifest/package discovery scenarios are regressions, not separately counted provider-effect witnesses.
- Copied emitted Core: public positive/negative declarations plus independent file/eval consumers exercise live graph replacement/restoration; the reused public SDK prestart fixture adds durable replacement/restoration while retaining earlier byte-stable handled-input and pending-prompt tests.
- **Five genuinely packed/installed probes:** actual PATH regular/fullscreen/JSON, durable RPC, and actual installed public Core/SDK with durable graph replacement. They are not copied-source/emitted-only evidence and do not establish a packed Server distribution.
- **One real Chromium journey:** existing package/control/shell/input/image effects, then ordinary native provider-on command without model work; model-input focus publishes a fresh datalist option without re-running package metadata, actual UI model selection and composer input reach BROWSER_NATIVE_PROVIDER, script-shaped assistant text stays inert, and native provider-off removes the live option/restores normal selection. No API interception, forced click, artificial input workaround, quota/deadline change or in-case retry.

### Exact receipts and failures retained

Final `ext02-provider-shared-qualified`: **`sha256:9e1b18267306bdc325006b9cf3d9d1107ce2ca94ed62507a4b8b8e6292fe84e9`**. Twenty-eight production/test/fixture inputs match in `/tmp/ext02-provider-shared-source-{host,image}.log`; `/tmp/ext02-provider-final-inputs` is the manifest. `/tmp/ext02-provider-shared-owning.log`: **14 complete files234 PASS**; `/tmp/ext02-provider-shared-types.log`: **workspace/parity PASS**. `/tmp/ext02-provider-shared-browser.log`: **one Chromium PASS**,zero retries. `/tmp/ext02-provider-shared-installed.log`: **five genuine installed PASS**,409 unselected.

Earlier `/tmp/ext02-provider-first.log`: two files18 PASS (the requested nonexistent provider-turn.test.ts is not credited). `/tmp/ext02-provider-second.log` preserves a build-only TS failure: index-signature defaultConfig.apiKey needed string narrowing and the RPC callback needed a captured non-optional runtime; no executable image claimed. `/tmp/ext02-provider-third.log` preserves a separate CLI compiler **SIGSEGV**, cause undetermined, with its source snapshot. No compiler flags/worker/deadline limits were altered.

`/tmp/ext02-provider-fourth.log`: **194 PASS/four FAIL**, frozen `ext02-provider-fourth-red-frozen` and image receipt. One new HTTP assertion incorrectly used status instead of native phase; one JSON assertion incorrectly expected string instead of native assistant blocks. Two real PTYs exposed an actual new reload regression: transient removal changed the selected alias to Mock. Restored native map-identity selection across reload; no input workaround or wait relaxation. Original `/tmp/ext02-provider-json-repro.log`, copied `/tmp/ext02-provider-json-repro-root` and independent native JSON wire `/tmp/ext02-provider-json-wire.log` distinguish actual correct physical/journal output from the bad JSON assertion.

Candidate `sha256:a829092b1bd420136d262de2703e339046e770999b642e002042ac4edba85a38` separately passed13 files222, the additional complete RPC state-process file12, types/five installed/Chromium in `/tmp/ext02-provider-{fifth,rpc-process,types,installed,browser}.log`. Subsequent own-prototype review found a real passive API-map bug. Initial `/tmp/ext02-provider-prototype-red.log` is a Docker setup failure125 (bind path), **not a test result**. Corrected disposable source-test copy in `ext02-provider-prototype-test-red-frozen` reproduces **one FAIL/six skipped**: `__proto__` returned an inherited object rather than undefined (`/tmp/ext02-provider-prototype-red-second.log`). Final own-data lookup fixes it; neither that red image nor the original setup failure was erased.

Prior image `sha256:5ebdc8369edd819a601435eeea28249ab4e28de5aaa8558a102e716d8e466e8e` separately passed14 files234/types/Chromium (`/tmp/ext02-provider-final-{owning,types,browser}.log`). Its first installed `/tmp/ext02-provider-final-installed.log` failed in beforeAll's real Core compiler with **SIGSEGV**;414 tests skipped, no installed success credited. Exact image also retained as `ext02-provider-final-installed-first-frozen`. Separate unchanged-image `/tmp/ext02-provider-final-installed-replay.log` gives **four PASS/one fullscreen5000-ms test timeout**,409 skipped: not five PASS. Removed the new provider probe's unrelated extra TTY new/model command journey in favor of its existing scoped input-context selection; kept actual provider/model/journal evidence and every original deadline. This is an ordinary supported native capability, not a forced/artificial input workaround or timeout increase.

The resulting bounded image `sha256:85be12d569c64ce9395c1a97aa71d50ef4bad18512974d711f04ddba0b41c4c1` separately passes14 files234/types/browser in `/tmp/ext02-provider-bounded-{owning,types,browser}.log`; its unchanged-image `/tmp/ext02-provider-bounded-installed-replay.log` passes all five installed probes. Its first installed `/tmp/ext02-provider-bounded-installed.log` retains an **unexpected worker SIGSEGV**,no tests run, exact `ext02-provider-bounded-installed-first-frozen`. The separate unchanged-image replay above passes all five; cause of the compiler/worker crashes remains undetermined, and no replay diagnoses or erases them. Original build/source snapshots remain under `/tmp/ext02-provider-{first,second,third,fourth,fifth}-source`. No generated/lockfile edits or execution-budget changes.

Further ownership review found an actual same-object regrant ABA: a pending request could survive disposal if a new explicit factory returned the identical Node singleton. `ext02-provider-regrant-red-frozen`, `/tmp/ext02-provider-regrant-red.log`: **one FAIL/six skipped**, promise resolved with Mock output instead of refusing. Native dispatch now captures its exact admitted lease before routing/other awaits and checks that same lease immediately before transmission, not merely whether any new lease currently blesses the object. Fresh calls through the regrant remain allowed; already accepted streams still finish. Intermediate `ext02-provider-lease-qualified`, `sha256:8ddebdda8168ffa3f51c1a3b663fbba65995b972ea825044a3b1fb98cfe833a5`, separately passed14 files234/types/five installed/Chromium (`/tmp/ext02-provider-lease-{owning,types,installed,browser}.log`). Further shared-object variants in `ext02-provider-shared-red-frozen`, `/tmp/ext02-provider-shared-red.log`, reproduce **two FAIL/five skipped**: another alias could lend a live grant to the old admission, and returning a borrowed native base through an alias could incorrectly revoke the base on removal. Captured managed admissions now require their original active leases, not a replacement/peer's lease; explicitly borrowed native bases stay borrowed and do not retain package metadata after alias removal. Final shared-image receipts above qualify these cases without erasing the earlier insufficient green receipts.

```bash
make test TEST_ARGS='packages/core/src/extensions/provider-host.test.ts packages/core/src/extensions/extension-registry.test.ts packages/core/src/sdk/execution-hooks.test.ts packages/core/src/sdk/public-consumer.test.ts packages/core/src/agent/prestart-process.test.ts packages/core/src/providers/model-catalog.test.ts packages/cli/src/commands/handler.test.ts packages/cli/src/rpc/rpc-controller.test.ts packages/cli/src/rpc/rpc-host-control.test.ts packages/server/src/api/extension-execution-http.test.ts packages/server/src/runtime/model-catalog.test.ts packages/server/src/api/typescript-extensions-process.test.ts packages/cli/src/cli/extension-execution-process.test.ts packages/cli/src/cli/extension-session-state-process.test.ts'
make typecheck
docker run --rm -e CI=true ext02-provider-shared-qualified npm test -- tests/functional-parity/installed-executable.test.ts -t 'executes owned session messages and stop through the actual installed|reserves installed Core startup and withdraws SDK pending prompts'
docker run --rm -e CI=true ext02-provider-shared-qualified node .docker/run-e2e.mjs e2e/extension-execution-live.spec.ts -g 'native package Settings host-control' --retries=0
```

Documentation/navigation/links/whitespace and independent56-ID/seven-state/11-surface validation: `/tmp/ext02-provider-docs.log`. **EXT-02 remains PARTIAL**: native OAuth registration/live-auth combinations, physical payload/assembled-auth-header/response/parsed-stream effects, session/navigation/compaction/reload, persistent rendering/editor/shortcuts, richer passive metadata and final host-matrix reconciliation still require actual delivery/qualification. These are the original approved requirements, not new permission requests or accepted gaps. Continue through them without treating this checkpoint or its commit as completion.

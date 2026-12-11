# Sessions, Persistence, and Compaction

> **Navigation:** See [`project-map.md`](../../project-map.md) for repository boundaries and Docker validation.

## Focused Reading

Load only the subtopic relevant to the change; the original sections are preserved in these files.

| Topic | Scope |
|---|---|
| [Persistence Flows](./persistence-flows.md) | Owns session append, serialization, compaction, branching and related persistence flows |
| [Session Invariants](./session-invariants.md) | Owns session invariants and the shared persistence test/change inventory |

## Overview

Effective provider context orders known message/command/summary/custom ancestry before wall-clock time. This prevents queued turns from moving ahead of their parents after a clock regression; unlinked legacy roots retain chronological fallback. Command projections retain their parent and original-ID alias, including after durable reload.

Sessions are the shared conversation record for CLI and Server. Core owns the runtime `Session` contract, the custom JSONL v2 journal, active/abandoned branches, forks/clones, effective model context, compaction, and JSON wire serialization. The persisted v2 marker is independent from `AI_HARNESS_CORE_API_VERSION`; advancing one does not silently advance the other.

Provider and tool turns described in [`providers.md`](../providers/providers.md) are persisted incrementally. Web hydration and pagination must preserve the same IDs, dates, revisions, and branch relationships.

## Architecture

```text
SessionManager -> in-memory domain state
       |-> JsonlSessionStore -> ~/.ai-harness/sessions/<id>.jsonl
       |-> compaction policy -> effective model context
       `-> serializeSession -> JSON API/import-export boundary
```

## Main Entry Points

| File | Responsibility |
|---|---|
| `packages/core/src/types/index.ts` | `Session`, `Message`, blocks, usage, settings and schema version |
| `packages/core/src/sessions/session-manager.ts` | `SessionManager`, `JsonlSessionStore`, entries, forks, clones and summaries |
| `packages/core/src/sessions/{session-context,branch-summarization,provider-branch-summarizer,session-custom-data}.ts` | Parent-based context, explicit bounded navigation summaries, tool-free provider adapter and bounded own custom JSON |
| `packages/core/src/sessions/serialization.ts` | Date hydration and provider-secret redaction at JSON boundaries |
| `packages/core/src/sessions/compaction.ts`, `compaction-{model-messages,cut,preparation,generation}.ts` | Legacy estimates,owned canonical projection/atomic cuts and bounded own-data generation/response evidence |
| `packages/server/src/api/session-pagination.ts` | Stable bounded `tail`, `before`, and `around` windows |
| `packages/web/src/store/session-store.ts` | API hydration, indexed windows, drafts and bounded browser cache |

## JSONL v2 Contract

Each line is one entry with a Unix-millisecond `timestamp`; v2 entries also carry `version: 2`. The manager advances newly appended message timestamps monotonically so context order survives coarse or backward-moving wall clocks.

| Entry | Purpose |
|---|---|
| `metadata` | Session identity, dates, workspace, branch, settings and cumulative usage |
| `message` | User/assistant/system/tool content, rich blocks, tool calls/results, parent and normalized usage |
| `command` | Shell command, parent, output, exit state and context policy |
| `compaction` | Parent, summary, first retained entry, token estimate, provider/model and summary-generation usage |
| `branch_summary` | Named summary with a durable parent, optional source provenance `fromEntryId` and summary-call provider/model/normalized usage |
| `custom` | Parented `customType` and optional bounded own JSON `data`, excluded from model context |
| `custom_message` | Parented `customType`/`content`/`display`, optional private `details`; content enters model context even when display is false |
| `context_edit` | Branch-relative future-context omission/text replacement; raw transcript and bills remain unchanged |
| `loadout` | Private post-hook request prompt/tool/model field deltas; never model transcript or browser DTO data |

See [context state](./session-context-state.md) for owned Core/SDK/RPC editing, private compaction checkpoints, migration limits, output-only compaction hooks and the SES scenario map.

Message entries may carry optional `api` provenance matching `/^[a-z][a-z0-9-]{0,63}$/`. New native Mistral assistant messages retain it across append/reload, canonical context and copies; malformed present values are rejected by `SessionManager` before append or skipped on journal read. It grants no transport, credential or billing authority. Legacy messages keep this field absent; see [provider API binding/history](../providers/mistral.md#native-mistral-custom-dialect).

Legacy unversioned message-only JSONL remains readable. Runtime dates are `Date`; API/import-export dates are ISO strings; persisted entry dates are numbers. `serializeSession()` does not write JSONL—it converts a whole session for JSON transport. Its public `redactProviderConfig` helper also backs JSON hydration and JSONL persistence: nested credential-like fields are omitted, safe data descriptors are copied with depth/node/collection/key limits, and getters, executable `toJSON`, cycles and unsupported values cannot become persisted provider metadata. This is field-based filtering; registered credential-value redaction and caller ownership remain separate. This remains an AiHarness v2 format; RPC tree responses are transport projections rather than the persisted representation.

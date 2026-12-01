# Workflow 1: Creating or Splitting a Topic

**When to use:** Document a new implementation domain or split a reference that is difficult to load selectively.

## Step 1 — Choose the Owning Theme

Create topics at `docs/ai/topics/<theme>/<subject>.md`, never directly under `topics/`.

| Theme | Owns | Starting reference |
|---|---|---|
| `providers/` | Provider execution, model policy, credentials and issuer-specific integration | [Providers](../topics/providers/providers.md) |
| `sessions/` | Journals, context state, SDK and run lifecycle | [Sessions](../topics/sessions/sessions.md) |
| `extensions/` | Extension loading, host effects, packages and code mode | [Extensions](../topics/extensions/extensions.md) |
| `cli/` | Startup, automation protocols, terminal interaction and assets | [CLI](../topics/cli/cli-reference.md) |
| `server/` | HTTP contracts, detached services and child-agent hosting | [Server](../topics/server/server-api.md) |
| `web/` | Browser state, view lifetimes, reconstruction and static demo | [Web](../topics/web/web-app-architecture.md) |
| `security/` | Cross-cutting trust, secret, resource and execution boundaries | [Security](../topics/security/security.md) |

1. Read the [index](../index.md), existing theme overview and related topics before choosing a destination.
2. Reuse an existing theme. Create a new lowercase kebab-case folder only for a distinct ownership boundary that cannot fit these themes; explain that boundary in the index.
3. Name subjects in lowercase kebab-case. Prefer contract names over `part-1`, `misc`, dates or numeric sequence names.
4. Keep cross-package integration with its owning behavior: provider-specific OAuth belongs in `providers/`, not a duplicate Server or security topic.
5. Put end-user and contributor guidance in `docs/users/` and `docs/contributors/`, not here.

## Step 2 — Decide Whether to Split

Target about 150 lines and review a document before 200 lines. Split by independently actionable contracts, flows or provider families, not arbitrary line counts. A coherent table may remain together when splitting would damage navigation.

- Extend an existing topic for a minor correction or an overlapping contract.
- Extract a focused topic when an agent can load it without reading unrelated material.
- Retain the domain overview as the entry point, with a `Focused Reading` table linking its subtopics.
- Keep shared contracts, entry points and test inventories in one owner; link from focused files instead of copying entire inventories.
- Preserve warnings, security boundaries, historical evidence scope and failed qualification notes with the extracted behavior. Moving a section does not validate its claims anew.

## Step 3 — Populate the Topic

Read `project-map.md`, the owning implementation and colocated tests. Document current behavior from source, not intuition or changelog notes. Use this outline; combine sections where appropriate:

| Section | Required content |
|---|---|
| Title and navigation | Link to `../../project-map.md` and the theme's overview |
| Overview | Exact ownership and exclusions; distinguish related subtopics |
| Architecture / Main Entry Points | Repository-root implementation paths and responsibilities, or an explicit link to the shared owning inventory |
| Public Contracts / Invariants | Concrete types, fields, authority and refusal boundaries |
| Critical Flows | Execution order, persistence, cancellation and cross-package integration |
| Associated Tests | Exact existing test paths and what they prove; link to a shared inventory when it owns those tests |
| Common Changes | At least two actionable changes with owning paths/contracts or precise shared guidance |
| Related Domains | At least two linked, relevant domain topics |

For example, `docs/ai/topics/providers/new-provider.md` starts with:

```markdown
# New Provider Contract

> **Navigation:** Read [project-map.md](../../project-map.md) and the [provider overview](./providers.md) first.
```

A focused topic plus its explicitly linked shared reference and `project-map.md` must provide enough context to begin safe work. Do not duplicate unrelated domains to make a file superficially self-contained.

## Step 4 — Migrate Links and Navigation

1. Move complete conceptual sections, including their constraints and evidence; remove the original bodies to avoid two competing owners.
2. Update incoming file links **and heading anchors** throughout tracked Markdown, including README, audits and human documentation. Restrict changes outside `docs/ai/` to the required link migration.
3. Rebase outgoing relative links from the new directory. Siblings use `./subject.md`; another theme uses `../theme/subject.md`; the project map uses `../../project-map.md`.
4. Add focused reading routes to the owning overview and reciprocal related-topic links where useful.
5. List every topic exactly once in `docs/ai/index.md`, grouped by theme, with measured line counts.
6. Update topic references in `project-map.md`; change package/validation facts only if they actually changed.
7. Update workflow examples and acceptance rules if introducing a new directory convention. Do not retain obsolete flat-path examples.

## Step 5 — Validate

```bash
find docs/ai/topics -type f -name '*.md' -exec wc -l {} +
make lint-docs
git diff --check
```

- [ ] Every topic lives in its owning thematic directory and appears once in the index.
- [ ] Navigation banners, shared inventories and related domains resolve.
- [ ] Each extracted section has one owner; no contract, warning or evidence caveat was lost.
- [ ] Source/test references support new or modified behavioral claims.
- [ ] No unresolved placeholders remain outside reusable templates; prose is English.
- [ ] Context counts are within 10% and oversized topics have been reviewed.
- [ ] Link/versioning and whitespace checks pass; report any unavailable validation.
- [ ] Run Docker validation from the project map if runtime or build behavior changed.

## Related Rules

- [Documentation acceptance](../acceptance/documentation-rules.md) — topic and navigation criteria.
- [Maintenance conventions](../AGENTS.md) — audience and authority boundaries.
- [Navigation workflow](./update-navigation-files.md) — inventories and context counts.

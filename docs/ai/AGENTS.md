# AI Documentation Maintenance Rules

Use these rules whenever you create, review, or modify documentation in `docs/ai/`.

## 1. Keep Domains Isolated

- Keep one conceptual domain per topic file in `topics/<theme>/<subject>.md`; do not add flat files under `topics/`.
- Reuse the thematic folders listed in `index.md`. Keep a shared domain overview with focused reading links; split large references by contract or flow, not numbered chunks.
- Keep topic files near 150 lines and below 200 lines unless splitting would harm navigation.
- Put shared repository navigation and validation guidance in `project-map.md`; do not duplicate it in every topic.
- Create a topic only when behavior does not fit an existing domain or an existing topic becomes difficult to navigate.
- Put end-user material in `docs/users/` and contributor guidance in `docs/contributors/`, not in `docs/ai/`.

Use this topic structure where applicable:

```markdown
# Domain Title
> **Navigation:** See [`project-map.md`](../../project-map.md) ...
## Overview
## Architecture
## Main Entry Points
## Public Contracts
## Critical Flows
## Associated Tests
## Common Changes
## Related Domains
```

## 2. Verify Before Editing

1. Read the complete target document. Consult the relevant sections of [`project-map.md`](./project-map.md) for source locations and validation requirements.
2. Inspect the owning implementation and colocated tests; never infer behavior from filenames or changelog notes.
3. Update only the owning domain. Link to a related topic instead of copying its content.
4. Update `index.md` and `project-map.md` when topics, package boundaries, entry points, persistence formats, or validation commands change.
5. Preserve unrelated work in the working tree.

## 3. Respect Audience Boundaries

| Location | Audience | Agent rule |
|---|---|---|
| `docs/ai/` | AI agents | Load the relevant topic and this rule set. |
| `docs/users/` | End users | Do not load unless the user explicitly asks to audit or update user documentation. |
| `docs/contributors/` | Human contributors | Do not load unless the user explicitly asks to audit or update contributor documentation. |
| `docs/screenshots/` | Humans | Inspect image metadata or source scenarios; use visual inspection only when required. |

Keep all files in `docs/ai/` entirely in English. Human-facing language directories retain their declared language.

## 4. Write Actionable Documentation

- Use imperative wording for rules and concrete file paths for implementation guidance.
- Use tables for comparisons and inventories.
- Prefix critical warnings with `[IMPORTANT]` or `[WARNING]`.
- Keep code examples contextualized and no longer than 20 lines.
- Name exact test files instead of vague test categories.
- Describe public contracts precisely; do not use empty interface placeholders.
- Use relative Markdown links and verify that every file target and heading anchor exists.

## 5. Preserve Versioning Boundaries

Keep repository references self-contained. Cite source, configuration, tests, and documentation that are present and versioned in AiHarness, including paths written as plain code text. Do not send readers to another checkout, an ignored file, or removed evidence. Identify generated and runtime paths as such, rather than as source files.

- Check both that a path exists in the working tree and that Git tracks it (or that it will be added with the change).
- Use `git check-ignore -v <path>` to identify ignored content.
- Run `make lint-docs`; predictive mode treats nonignored new files as intended additions.

## Validation Checklist

Before finishing any documentation change:

- [ ] Match claims against source and tests.
- [ ] Keep `docs/ai/` content in English and within its domain.
- [ ] Remove unresolved placeholders outside reusable templates.
- [ ] Confirm topic navigation, associated tests, common changes, and related domains.
- [ ] Update navigation inventories and measured line counts when needed.
- [ ] Run `make lint-docs` and `git diff --check`.
- [ ] Run the Docker validation required by `project-map.md` when code or runtime behavior changed.
- [ ] Review only the files you changed and report any validation that could not run.

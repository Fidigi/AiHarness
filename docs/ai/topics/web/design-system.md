# Web Design System and Minimalist UI

> **Navigation:** Read [project-map.md](../../project-map.md) and [Web architecture](./web-app-architecture.md) first. Use this topic for visual changes; [view and Settings lifetimes](./view-and-settings-lifetimes.md) owns interaction/state authority.

## Overview

Preserve a minimal, icon-led interface: neutral layered surfaces, a blue action accent, consistent thin icons and contextual navigation instead of repetitive textual chrome. Minimalism reduces visual noise, not functionality, accessible names, feedback or consent.

The implementation and owning tests below define the design contracts. Recheck visual changes against the current browser and accessibility tests.

This is an implementation guide, not a standalone component library. Styles remain distributed across global and feature-owned CSS; there is no universal spacing/radius token scale or single reusable button component to assume.

## Main Entry Points

| Repository-root path | Responsibility |
|---|---|
| `packages/web/src/themes.css` | Semantic surface, text, border, action, status, syntax and command-ANSI colors |
| `packages/web/src/index.css` | Global typography, focus, layout, shared SVG sizing and icon-control defaults |
| `packages/web/src/agent.css` | Agent/dialog styles and reduced-motion override |
| `packages/web/src/components/Icon.tsx` | Typed decorative SVG icon vocabulary |
| `packages/web/src/components/IconControlHints.tsx`, `packages/web/src/App.tsx` | Shared visual hints for existing icon-only control names; App mounts the owner |
| `packages/web/src/store/preferences.ts` | Validated theme, content-width and base-font preferences |
| `packages/web/src/components/SettingsView.tsx`, `packages/web/src/components/settings-categories.ts` | Settings dialog and category/contextual navigation |
| `packages/web/src/settings.css`, `packages/web/src/workspace-panel.css` | Feature-owned Settings and explorer/reader presentation |
| `packages/web/src/components/{ChatView,Sidebar,WorkspacePanel}.tsx` | Native controls, disclosures, navigation and responsive workspace composition |

## Visual Hierarchy and Density

- Use quiet canvas/panel/raised/input surfaces to distinguish regions; use borders and spacing before adding decorative cards or saturated fills.
- Keep the main content readable and routine utilities compact. Group secondary operations in existing named disclosures/options surfaces rather than adding another permanent action row.
- In a new, empty draft, place the AiHarness identity and current workspace/branch above the same composer. Suppress this introduction on short viewports or with the mobile keyboard open; keep checkout selection in the existing composer controls.
- Keep explicit text for Save, Stop, deletion, authentication and consent where an icon alone is ambiguous. Not every action should become icon-only.
- Preserve the explorer on the left below conversations and the reader beside the main content at desktop widths. Narrow layouts use the existing combined/overlay fallback, not a second file-state owner.
- Settings uses a large centered desktop dialog and full-screen mobile presentation. Top-level categories retain icons **and labels**, followed by contextual navigation and detail; narrow layouts use the existing category picker and overview/Back flows.
- Visual/browser preferences apply immediately; configuration saves remain per form. A cleaner layout must not introduce a universal Save transaction, implicit mutation or hidden loss of drafts.

## Color, Typography and Spacing Contracts

| Intent | Reuse |
|---|---|
| Region hierarchy | `--surface-canvas`, `--surface-panel`, `--surface-raised`, `--surface-input` |
| Hover and selected state | `--surface-hover`, `--surface-selected` |
| Primary/secondary text and links | `--text-primary`, `--text-secondary`, `--text-link` |
| Subtle separators / control boundaries | `--border-subtle`, `--border-control` |
| Primary action and its foreground | `--accent`, `--on-accent` together |
| Focus | `--focus-ring` |
| Success, warning, danger | `--status-*` with the corresponding `--surface-*` role where applicable |

Use semantic roles instead of adding a component-specific hardcoded palette. Light/Dark have explicit declarations; Mist/Rose/Pine override surfaces/borders while retaining shared dark text/status roles. System resolves to Light/Dark in `store/preferences.ts`. Terminal, generated diagrams and document canvases retain separate rendering palettes; do not recolor their content indiscriminately.

Appearance uses a labeled native radio group for the reference palettes (including System and both high-contrast variants) and the original AiHarness choices. `data-swatch` reuses each theme's semantic roles locally; keep the outer selection outline in the active page theme. The check icon and underlined keyboard focus distinguish state without relying on color. Keep the 44px minimum radio target and one tab stop across the group. Arrow selection applies the existing browser preference immediately, independently of configuration drafts.

Qualify the explicit high-contrast palettes and browser forced colors separately. Aim for 7:1 on semantic text and at least 3:1 for required control edges or state markers. Keep measured command ANSI colors and the terminal's own Light/Dark canvas independent. Use actual composited backgrounds when measuring, not just token pairs. Diff lines keep their `+`/`-` prefixes. In forced colors, shadows can disappear: keep a system-color edge for an addressed Source line and an active extension tab, and keep the filled, hollow or square terminal state markers alongside their accessible descriptions.

Fresh profiles use a 14px interface and an 820px content width. Keep the saved size/width semantics (historically 16/1000); explicit resets set 14/820. The width caps the native conversation view within the space left by the two panes, rather than imposing a minimum viewport width.

Appearance's Fonts and layout controls choose independent local interface and monospace names and weights (100–600). Apply one installed family on Enter or blur; an unavailable name falls back to the original stack. Names are quoted and validated, not interpreted as CSS or URLs. A separate conversation size (12–24px) affects reading and drafting without changing the saved interface size. Resetting that size returns to interface inheritance and the Terminal's original 13px. An explicit conversation size sets the PTY font to one pixel less and refits the existing xterm; do not reconnect it. Preserve 16px minimum in the compact main composer, ordinary heading and syntax emphasis, and the Terminal's 700-weight bold.

`store/typography.ts` initializes the optional typography record in the head and applies changes across tabs. The existing optional appearance stylesheet carries the additional CSS roles. The visible reader anchor, selected file and run stay owned by their current view as type changes; use the existing scroll and terminal fitting owners rather than remounting surfaces.

Reuse adjacent feature spacing, radii and type hierarchy rather than inventing a new global scale in one feature. Keep long technical names bounded/wrappable and test actual padded containers, not just the page scroll width.

## Icon Controls and Discoverability

`Icon` accepts only its declared `name` keys. It renders a 24×24 viewBox with `currentColor`, no fill and a 1.75 stroke; `.ui-icon` normally displays at 18×18 CSS pixels. SVGs are decorative (`aria-hidden="true"`, `focusable="false"`); the owning button or link supplies the translated accessible name.

For a routine utility, reuse the native control and shared icon rather than an emoji, a new icon dependency or an interactive SVG:

```tsx
<button type="button" aria-label={t('common.close')} onClick={requestClose}>
  <Icon name="close" />
</button>
```

This example assumes the component's existing `t` and `requestClose` bindings. Keep real anchors for navigation and buttons for actions. Expose actual toggle/selection/disclosure state through `aria-pressed`, `aria-current` or `aria-expanded` as appropriate; a changed icon/color alone is not enough.

`IconControlHints` detects named, text-empty buttons/links with a direct `.ui-icon` child. It mirrors `aria-label` (or `title`) on keyboard-visible focus; pointer hover adds a fallback only without a native title and not for touch. The visual hint is hidden from assistive technology, does not take focus or register an Escape lease, follows scroll geometry and retires when its owner/name/visibility changes. It supplements the control's name; it never creates that name or executes an action.

Shared low-specificity CSS gives icon controls 28px minimum dimensions, or 36px on coarse pointers, an inset active marker and disabled opacity/cursor feedback. Existing larger component targets must win. Specific mobile menu/file controls and several form-label targets use 44px; do not claim a universal 44px rule or shrink those larger targets to the shared minimum.

## Accessibility and Responsive Flows

1. Give the control its translated name, native semantics and state before choosing an icon-only presentation. Keep feature-only copy in its existing lazy bilingual message owner.
2. Preserve visible keyboard focus: global `:focus-visible` uses a 3px outline with 2px offset, and forced-colors uses `Highlight`. Check clipping inside actual scroll containers.
3. Keep touch/keyboard actions discoverable without hover. Preserve existing file upload, row-action, resizing and width-control paths rather than hiding them with compact styling.
4. Check the actual remaining chat column with explorer/reader open, long EN/FR labels, zoom and font preferences. Wrap controls without covering the composer, Stop, queued work or Back-to-bottom.
5. Reuse existing focus traps, Escape ownership, inert backgrounds and guarded focus return. A hint is not a dialog; a maximized reader is. See [view lifetimes](./view-and-settings-lifetimes.md#rendering-and-extensions).
6. Preserve reduced-motion handling in `agent.css`. Visual refactoring does not grant browser extension HTML/DOM execution or change backend trust/credential authority.

## Associated Tests

| Test | Relevant evidence |
|---|---|
| `e2e/accessibility.spec.ts` | Major-surface axe checks, named/decorative SVG controls, measured targets; EN/FR keyboard hints, contrast, mode states, active/disabled feedback and chat-column fit |
| `e2e/visual.spec.ts` | Owning responsive Light/Dark comparisons plus explicit high-contrast transcript/ANSI and Appearance checks |
| `e2e/{files,app,terminal-controls,conversation-live}.spec.ts` | Contrast of diff, editor and notice states; separate forced-color checks for targeted Source, active modes, Terminal status and the compact extension tab |
| `e2e/workspaces.spec.ts` | Draft identity follows checkout changes and short viewports without losing the unsent draft or attachment |
| `e2e/settings-navigation.spec.ts`, `e2e/settings.spec.ts` | Contextual desktop/mobile navigation, keyboard/focus, theme radio selection and persistence, forced colors, field containment, checkbox-label geometry and scoped form behavior |
| `e2e/settings-drafts.spec.ts` | Keep/Discard presentation and focus, retained private drafts and no implicit writes |
| `packages/web/src/store/preferences.test.ts` | Validated appearance preferences and persistence |
| `e2e/appearance-system.spec.ts`, `e2e/terminal-lifecycle-live.spec.ts` | Typography before entry, cross-tab/reload and reset, fallback, reading anchor, and geometry/bold/ownership of the actual PTY |
| `packages/web/src/hooks/useFocusTrap.test.ts`, `packages/web/src/services/escape-stack.test.ts` | Focus lifetime and layered keyboard ownership |
| `tests/desktop-accessibility/settings.spec.ts` | Separate actual Linux Chromium/Orca/native-zoom evidence, not a headless or human/device certification |

Axe success alone does not establish visual hierarchy, usability or all-theme quality. Review fresh affected captures, keyboard paths, responsive states and contrast. Tests use synthetic APIs/accounts; no live credentials are needed.

## Common Changes

- **Add a utility action:** use `components/Icon.tsx`, the owning component and its feature CSS/messages. Reuse an existing icon; add a path only for a genuinely missing symbol. Extend the owning accessibility scenario only for an uncovered name/state/hint/keyboard contract.
- **Adjust palette or density:** change `themes.css` for shared color semantics, or the feature stylesheet for layout. Check Light/Dark, retained alternate themes and user font/width choices; preserve existing larger targets and focus clearance.
- **Reorganize a surface:** retain its native controls, permissions, saves and state owner. Pair this topic with the [view/Settings contract](./view-and-settings-lifetimes.md), then review the existing relevant browser scenarios and Docker-generated baselines without weakening tolerances or assertions.

For documentation-only changes run `make lint-docs` and `git diff --check`. For component/CSS behavior use `make typecheck`, `make test` and `make test-e2e` in Docker as required by the project map; use `make test-accessibility` for that separate native-AT scope. Update visual references only after reviewing the intended change, never merely to make a comparison pass.

## Related Domains

- [Web architecture](./web-app-architecture.md) — ownership and entry points.
- [View and Settings lifetimes](./view-and-settings-lifetimes.md) — navigation, drafts, modal/focus and responsive authority.
- [Build and reconstruction](./build-and-reconstruction.md) — lazy assets, bundle budgets and broader browser test inventory.

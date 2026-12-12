# Keep armed one-shot terminal modifiers distinguishable without color alone

Frozen `3e44ebca0ae7886a9599bb3712238bd1b2ffec3f`, Docker `ai-harness:v013-3e44ebca`, [exact image ID](./receipts/image.txt). This addresses a separate VIS-10 state from the [selected terminal row](../2026-12-12-terminal-strip-forced-colors/README.md). The existing browser test checks one-shot input, focus and `aria-pressed`. Forced colors flatten the active background and shadow; the armed key retains a color cue but no difference in border width. The lazy `terminal-panel.css` gives only pressed direct keypad children a 3 px block-end border in forced colors, preserving the existing 1 px unarmed border and ordinary styling. No input, command or PTY policy change.

## Exact boundary and visual review

The existing one-shot test now runs in FR/light 320 and EN/dark 390. Tap CTRL, confirm focus stays in the xterm input, then confirm the thicker marker. One `c` reaches the intercepted terminal as `0x03`, the marker returns to 1 px, and the next `c` is literal. ALT similarly arms and clears with the existing exact input and application cursor assertions, including combined modifiers. The fixture still observes one terminal creation and no delete. This is Chromium emulated touch and forced colors over a controlled transport, not physical-device/AT input.

| Profile | Previously armed | Armed with marker | After consumption |
|---|---|---|---|
| FR/light 320 | [before](./captures/fr-light-320-before-modifier-armed.png) | [armed](./captures/fr-light-320-after-modifier-armed.png) | [consumed](./captures/fr-light-320-after-modifier-consumed.png) |
| EN/dark 390 | [before](./captures/en-dark-390-before-modifier-armed.png) | [armed](./captures/en-dark-390-after-modifier-armed.png) | [consumed](./captures/en-dark-390-after-modifier-consumed.png) |

Both reviewed profiles show the thicker edge only while armed and keep their two-row key layout and terminal output. The empty-state copy behind the dock is partly clipped even before the change. Six unchanged ordinary desktop/tablet/mobile light/dark gallery references were replayed; desktop has no coarse-pointer keypad claim.

## Candidate verification and failed attempts

Freeze by `git archive 3e44ebca` extracted with `tar --touch`; stage the pinned `build-inputs/plantuml.jar`. `make build-test IMAGE_TEST=ai-harness:v013-3e44ebca PLANTUML_OFFLINE=1` and `make typecheck IMAGE_TYPECHECK=ai-harness:v013-types-3e44ebca PLANTUML_OFFLINE=1` both pass ([build](./receipts/build.log.gz), [types](./receipts/typecheck.log.gz)). The [bundle receipt](./receipts/budget.txt) records **184,317 B** eager against the unchanged 184,320 B cap, 49 JS chunks, and [140 Web dist entries](./receipts/candidate-web-assets.txt).

- The first predecessor test overlay exits **139** before output ([console](./receipts/red.log.gz)); [artifact copy](./receipts/red-launch.txt) cannot find `/app/test-results`. A separate [diagnostic invocation](./receipts/diagnostic.log.gz) on the same image and spec reaches both assertions and fails at **1 px vs 3 px**. No retry or exception for the first failure.
- `6874bda6` fails the unchanged eager cap at **184,321 B** ([log](./receipts/6874bda6-build.log.gz)); grouping the rules alone at `4cc1667f` fails at **184,324 B** ([log](./receipts/4cc1667f-build.log.gz)). Neither candidate reached test bodies. The retained rule scopes the indicator to the keypad's direct children and passes the existing cap.
- [Runner](./run.sh), one worker and zero retries: [six focused browser passes](./receipts/focused.log.gz) (two extended modifier cases and four terminal strip cases), [one native touch PTY browser pass](./receipts/native.log.gz), [two source-HTTP PTY passes](./receipts/owners.log.gz) and [six unchanged gallery passes](./receipts/visual.log.gz). The physical PTY and intercepted forced-color evidence are distinct.

**Disposition:** bounded VIS-10 non-color state feedback; no wider native AT, OS, unified panel or whole QA-01 qualification. No criterion promotion.

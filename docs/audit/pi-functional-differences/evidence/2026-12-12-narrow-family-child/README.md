# Keep a reopened narrow Family overlay reachable over the child preview

**Bounded VIS-09 / PAR-01 evidence.** At FR light 320×640, the parent toolbar positions Family absolutely; the `.chat-view` overflow clips its lower edge when the saved child's preview occupies the lower part of `main`. The toolbar's no-wrap rules also ellipsize the saved section heading and the In panel caption. The lazy `subagent-panel.css` permits overflow and wrapping only when a child preview and the toolbar Family overlay are both present in the narrow portrait layout without the virtual-keyboard state. The product change uses existing DOM and does not change any route, member, or focus policy.

## Exact boundary

The existing emitted-Server saved-child Details/Parent control now checks that the heading and selected caption fit, the whole row is in the viewport, and its upper and lower edges both hit the exact saved row. It still checks the separate forced-color marker while Close has focus. Escape returns focus to Family's launcher and keeps the preview, exact parent route and Unicode draft; one bounded `limit=80` read with exact cwd/parent and no child lease occurs through the preview checkpoint. Explicit Details remains the separate action that acquires the child lease. No extra model run is dispatched.

| Locale / theme / viewport | Predecessor | Candidate |
|---|---|---|
| FR light 320×640 | [Before](./captures/fr-light-320-before.png) | [After](./captures/fr-light-320-after.png) |
| EN dark 390×844 | [Before](./captures/en-dark-390-before.png) | [After](./captures/en-dark-390-after.png) |
| EN light 1440×900 | [Before](./captures/en-light-1440-before.png) | [After](./captures/en-light-1440-after.png) |
| FR dark 1440×900 | [Before](./captures/fr-dark-1440-before.png) | [After](./captures/fr-dark-1440-after.png) |

At 320 px both formerly ellipsized labels wrap in the reviewed candidate. Family temporarily overlaps the top of the child header rather than being clipped behind it; Escape reveals the child's own actions again. This is not a claim that both panes' controls are simultaneously available while the overlay is open. EN 390 and the two desktop profiles retain their composition. No claim for physical touch, screen-reader speech, landscape, reduced keyboard, or a combined overlay with Files and the active dock.

## Candidate and failure receipts

Frozen `a80ae08d66907a1302a8a32ba97075c819b5d4c5`, Docker `ai-harness:v013-a80ae08d`, [image ID](./receipts/a80ae08d-image.txt). Extract `git archive a80ae08d` with `tar --touch`, stage the pinned offline PlantUML JAR and run `make typecheck IMAGE_TYPECHECK=ai-harness:v013-a80ae08d PLANTUML_OFFLINE=1`. Image build and workspace/parity types pass; the unchanged limit is **184,320 B** and [measured eager size](./receipts/a80ae08d-budget.txt) **184,304 B** (49 JS chunks, 140 asset paths).

- On `88613e97`'s image, overlay only the candidate spec and [historical Family config](./family-live.config.ts) before Docker starts. Run `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test --config=e2e/family-live.config.ts e2e/subagent-lifecycle-live.spec.ts -g 'saved child details return' --workers=1 --retries=0 --reporter=list`. The initial probe has three passes and one FR 320 failure at the label fit assertion. A separate [edge-first overlay](./edge-first.patch) on the same image, filtered with `-g 'saved child details return fr/320'`, fails the row-edge hit check independently. No retries, update flag, or product overlay.
- Frozen candidate: use the [unchanged browser runner](../2026-12-12-saved-child-forced-colors/run.sh) with `a80ae08d` and modes `focused`, `visual`, `neighbors`. Standard host, one worker, zero retries, no snapshot update. The four focused profiles pass with the emitted Server and mock provider; the six ordinary gallery cases pass against the same references. The separate neighbors command is **6/7**, exit 1: the FR/320 phone dock worker exits with `code=null, signal=SIGSEGV`. Playwright reports that case at 0 ms and no case screenshot or trace was copied for it; the precise phase and cause are unknown. EN/390 follows and passes. No retry was run; the FR 320 no-dock pass is not dock qualification. Native browser/dock controls and intercepted standard gallery remain distinct.

No criterion status changes. This does not qualify shared tabs, concurrent notice/keyboard/dock intersections, or QA-01 aggregate acceptance.

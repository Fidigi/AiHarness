# Mark the displayed side member in Family — 2026-12-13

**Bounded PAR-01 / VIS-10 evidence.** Candidate `23b08877ac705709a07d37ce6c4f61eac1bc75a6`. The [existing Family behavior](../2026-12-10-family-current/README.md) distinguishes the main conversation (`aria-current="page"`) from the side member shown in the pane (`aria-current="true"`, In panel). The lazy `subagent-panel.css` reuses the saved-child 3 px inline-start system-color edge for the displayed side link in forced colors. Neither the parent link nor a different side gets this pane marker; the existing saved-child edge is retained. No route, trust, run, focus or normal-theme behavior changed.

The new cases use an emitted Server, compiled Web and two disposable side members. Keyboard opening and Tab put the outline on Family's Close button, while the actual side link retains the marker and exact parent/cwd/side address. Escape dismisses only Family, restores focus to its invoker, and leaves the side URL and Unicode draft intact. No neighbor state read or browser mutation is observed during that interaction (ordinary read-receipt traffic is excluded).

| Chromium keyboard profile (844 px high) | Predecessor dedicated host | Candidate standard host |
| --- | --- | --- |
| EN light 1440 | [Before](./before/en-1440.png) | [After](./after/en-1440.png) |
| FR dark 1440 | [Before](./before/fr-1440.png) | [After](./after/fr-1440.png) |
| FR light 320 | [Before](./before/fr-320.png) | [After](./after/fr-320.png) |
| EN dark 390 | [Before](./before/en-390.png) | [After](./after/en-390.png) |

Reviewed the four pairs. The edge is distinct from the Close outline and remains legible in both system palettes. The French header wraps on the phone without covering the marked row or the draft. The standard and dedicated harnesses can produce different incidental content (including the offline indicator); this is not a pixel-equivalence comparison across hosts. No coarse-pointer, headed AT speech, wider tab composition or Pi Web equivalence claim.

## Verification

- **Predecessor `76796771`** with only the new browser spec and [existing dedicated config](./settled.config.ts) overlaid: **0/4**, exact selected-link assertions reach 0 px instead of 3 px. First product proposal `ee41228b` fails the Web eager budget at **184,322 / 184,320 B**; types and browser did not run there.
- **Retained image:** frozen build and types pass at **184,309 / 184,320 B**, 49 JS chunks. The first dedicated network-none candidate browser command exits **139** with empty console, no OOM and no `/app/test-results`. No case count, process phase or native cause is inferred. The logs, exit, [container](./receipts/23b08877-browser-container.txt) and copy failure remain separate; the same command was not rerun.
- **Independent standard configuration:** **4/4** exact Family side cases, using the same real emitted Server inside the case, with the standard host setup and isolated bridge external to it. **4/4** separate saved-child current marker and Parent return controls, **6/6** ordinary child gallery (no reference updates), **2/2** source HTTP and **5/5** Web native-link cases. These do not replace the failed dedicated command or qualify the aggregate suites. No real accounts or remote providers.

Freeze `git archive` + `tar --touch`; stage offline `build-inputs/plantuml.jar` SHA-256 `71972b58fe9208a78bbed614c806042b8404ca5f24022581d986bd9a1cc9463e`. `make typecheck IMAGE_TYPECHECK=ai-harness:v013-23b08877 PLANTUML_OFFLINE=1`; [runner](./run.sh), [image ID](./receipts/23b08877-image.txt), [budget](./receipts/23b08877-budget.txt) and separate receipts. All browser commands use one worker and zero retries. No promotion, policy change, full-root or aggregate E2E pass claim.

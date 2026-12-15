# Close NEW-08: explicit Web extension argument completion

**Verified candidate:** `1d63bb24699af1a96ef2f79b012fcabcb15118c5` ([image ID](./receipts/image.txt), [pinned PlantUML check](./receipts/plantuml.txt), [build and typecheck](./receipts/1d63bb24-typecheck.log.gz), [184,211 / 184,320 B eager gzip](./receipts/bundle-exact.txt)). Upstream pins and ordinary command submission are unchanged.

## Acceptance

| Clause | Evidence |
|---|---|
| Owned native completion, not a command invocation | An installed project package opts in with `registerCommand`'s `completeArgument` callback. The scoped palette reports only an opaque registration ID. The browser POST is distinct from the command/run routes. A saved, trusted foreground conversation and current registration are required; the server checks canonical cwd, trust and applicable generation leases before and after the callback. Stale IDs, mismatched cwd, revoked trust, invalid cursor, overlong or control-bearing output and known synthetic secrets are refused in the authenticated [HTTP/Core owner run](./receipts/final-owners.log.gz). The frozen callback input contains only argument text, its relative caret, session ID, cwd and a cancellation signal. No command handler, provider stream, run or journal write occurs. |
| Exact inert text and caret | Both [installed browser cases](./receipts/final-focus.json.gz) put the caret after `É` in `É tail`. One explicit action passes caret `1` and inserts `-clé<&>` literally before the untouched ` tail`, with focus and caret returned to the composer. English uses real Tab then Enter; French uses coarse-pointer tap on a control at least 44 px tall. Loading the palette and typing do not invoke the callback. Send remains separate. |
| Text, caret, IME, cancellation and view retirement | In each profile five held callbacks are withdrawn on Escape, ArrowLeft, typing, composition start (including an IME Enter), and leaving for the exact peer conversation. A server-side marker records `AbortError`, not the three-second deadline. Returning to the source keeps its own draft and the peer sends nothing. The package returns a late `STALE` insertion after abort but it is never applied. Both native states have empty journals and no model run; no dispatch request or command marker is observed. |
| Existing paths and visual references | [19 browser neighbors](./receipts/final-neighbors.json.gz): two Chat controls (IME submit and existing palette/widget interaction), three native command/interaction journeys including both installed alias cases across reload, and 14 unchanged visual references (process/interaction and global palette). The tool wrapper reached its 135 s limit; [the original container](./receipts/final-neighbors.state) later supplied exit 0 and the complete 19/19 report. This was recovery from that invocation, not a replay or a changed Playwright timeout. |

## Visual review

| Profile | Before explicit completion | After insertion |
|---|---|---|
| EN dark, 1440 × 900 | [Named secondary action](./captures/en-action.png) | [Literal draft, composer focus](./captures/en-inserted.png) |
| FR light, coarse 390 × 844 | [Named 44 px action](./captures/fr-action.png) | [Literal draft, composer focus](./captures/fr-inserted.png) |

The named action fits in the composer controls without obscuring Send; the full-size English view retains its inline settings. No golden references were regenerated. This is Chromium keyboard/touch emulation and synthetic composition events, not a physical-device or screen-reader claim.

## Earlier outcomes and replay

- The [predecessor overlay](./receipts/predecessor.json.gz) on `142bb0cf` (same product bytes as audit-only `592b39d8`) failed both profiles at the missing named action after the package install.
- `adbf6309` [build](./receipts/adbf6309-typecheck.log.gz) stopped on TypeScript ref initialization and return-path errors.
- `41bb463f` [built](./receipts/41bb463f-typecheck.log.gz) but [both installed journeys failed](./receipts/focus-41bb.json.gz) at the next explicit action just after IME commit. The editor's post-IME Enter guard remains; it no longer blocks explicit activation of the separate completion button. Final tests additionally distinguish request cancellation from the timeout.

Use a frozen `git archive` extracted with `tar --touch`; stage the pinned `build-inputs/plantuml.jar`, and run `make typecheck IMAGE_TYPECHECK=ai-harness:v013-1d63bb24 PLANTUML_OFFLINE=1`. For the browser, copy [argument-review.config.ts](./argument-review.config.ts) to `e2e/`. Use `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test … --workers=1 --retries=0 --reporter=list,json`, with `CI=1`, a disposable internal bridge, `--init --shm-size=1g`, and the reported selections. The 67 source owner cases use `--network none`: `extension-registry.test.ts`, `extension-execution-http.test.ts` and `composer-submit.test.ts`. [SHA-256 inventory](./SHA256SUMS).

**NEW-08 is DONE** for explicit, single-insertion Web argument completion in the foreground saved conversation. This does not open background completion, side/child execution, custom Web cards, a browser extension sandbox, or integrated QA-01 qualification.

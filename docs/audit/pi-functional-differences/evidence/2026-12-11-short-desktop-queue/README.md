# Queue actions above a live dock at 600 px on a wide desktop

**Frozen test candidate:** `bd12e1f4d7d50d8da3d8aad2d1a9a8872cce2f38`; test image `sha256:3bd0e6bbb50897a0fb0c4e0ba102377f2480f579b2c8422971d3188a79dc8b4d`. VIS-03, VIS-05, VIS-09, VIS-10 and QA-01 remain PARTIAL. The [previous 600 px case](../2026-12-11-short-desktop-dock/README.md) had an unsent draft and ready Files, not a held run with a pending follow-up. The final candidate is test-only; the attempted CSS changes are not retained. [All 140 emitted Web paths and SHA-256 digests](./receipts/web-manifest-comparison.txt) match `7e869623`.

## Qualified wide case

- The existing emitted Server/real PTY journey opens a disposable file and queues one follow-up while a loopback model streams. After the EN/dark viewport changes from 1440 × 900 to 1440 × 600, before any activation or scrolling to the controls, the editor, Stop, Recall, Clear and file Download pass center hit tests above the dock. The Recall text has no horizontal overflow and the exact source line remains fully in view. This does not claim queue submission began at 600 px or that the whole transcript fits at that height.
- At 600 px, Enter on Recall restores the exact local draft and leaves the same pending item; Enter on Clear empties only the queues while the original model continues streaming. Explicit Stop then stops that run. The browser sends exactly one queue POST (before resize), one queue DELETE and one exact Stop POST. The draft, address, single file GET, one upstream model call and original running PTY survive. Download is hit-tested, not activated.
- Frozen [build within unchanged budget](./receipts/bd12e1f4-build.log), [typecheck](./receipts/bd12e1f4-typecheck.exit), [five native conversations](./receipts/bd12e1f4-models.log), [two PTY lifetimes](./receipts/bd12e1f4-native.exit), [nine selected Files asset cases](./receipts/bd12e1f4-assets.exit), [67 owner checks](./receipts/bd12e1f4-owners.exit), [13 terminal controls](./receipts/bd12e1f4-controls.exit) and [eight no-update visual controls](./receipts/bd12e1f4-visual.exit) passed. The FR 1060 × 900 and EN/FR phone cases remain distinct neighbors.

## Narrow desktop limitation

| Attempt | Exact result in the 600 px probes |
| --- | --- |
| Candidate geometry checks overlaid on `7e869623` | [EN/1440 passes, FR/1060 fails on Stop](./receipts/probe.log). [FR baseline](./captures/fr-light-1060-baseline.png): the wrapped header and queue collide above the editor. |
| `dde0ccd8`: extend existing compact height and queue breakpoints | [Build exit 2](./receipts/dde0ccd8-build.log): 184,321 B gzip exceeds the unchanged 184,320 B cap. No browser validation. |
| `77c68998`: share the 600 px media query | Builds within the cap. [FR fails on Recall](./receipts/77c68998-models.log); [capture](./captures/fr-light-1060-compact-attempt.png) shows it partly clipped at the top of the editor. Four conversation neighbors pass. |
| `c0254285`: additionally constrain the empty composer height | Builds within the cap. [FR fails on Stop](./receipts/c0254285-models.log); [capture](./captures/fr-light-1060-empty-composer-attempt.png) shows it overlapping transcript/queue text. Four conversation neighbors pass. |

`bd12e1f4` restores the production CSS bytes from `462545ee` and bounds the new 600 px checkpoint to EN/1440, with the original tall FR assertions preserved. Resolving the constrained FR layout still requires more room for the wrapped Chat chrome without clipping the run control or queue; neither partial CSS variant was accepted.

## Visual review

The [EN/dark 1440 × 600 pending state](./captures/en-dark-1440-pending.png) keeps editor, file reader and queue adjacent above the terminal without overlap. [After targeted Stop](./captures/en-dark-1440-stopped.png), the recalled draft remains in the editor and the same file and PTY are visible. The [FR/light 1060 × 900 neighbor](./captures/fr-light-1060-tall.png) still wraps the Recall label beside Clear in the narrow Chat column; it is not evidence for the failed short profile. Pinned Pi Web `0.21.0` [desktop light](../2026-12-06/pi-web/captures/desktop-light-files.png) and [desktop dark](../2026-12-06/pi-web/captures/desktop-dark-files.png) show a separate source/preview surface and bottom editor, but neither shows the pending queue and PTY at 600 px. No matched runtime, short-window FR, physical input or speech claim.

Build from the frozen archive with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-bd12e1f4 PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [conversation config](./settled.config.ts) and [checksums](./SHA256SUMS). To reproduce the two-profile baseline probe, overlay `e2e/conversation-live.spec.ts` from `dde0ccd8` and the conversation config on `7e869623`, selecting `native model Stop with Files`, one worker and zero retries.

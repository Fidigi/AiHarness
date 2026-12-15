# Keep the installed questionnaire through a rejected executable reload

Candidate `dd519dd1ce2b67c2ede4f3a8e967ee42cc792082`, Docker image [exact ID](./receipts/image.txt), `ai-harness:v013-dd519dd1`. Test-only increment in `e2e/conversation-live.spec.ts`. The source HTTP owner already distinguished rejected and successful rebuilds. The installed browser journey covered package removal without reload and successful reload, but not a rejected rebuild between those two steps.

## Exact boundary

The existing trusted disposable project installs the native local questionnaire package. While its tool awaits an answer, the user has a specific selection and unsent Unicode note. Remove only the package catalogue entry, then introduce one invalid local extension in the disposable project. A session-scoped native HTTP reload returns `200` with `committed: false`, `restartRequired: true` and the exact session ID. The same run stays in its tool phase with the same pending requests; no browser response POST or next provider request occurs. The exact route, selection, text and textarea focus remain. This is a rejected **executable** generation, not a package warning on a committed reload.

Delete the invalid fixture and retry the existing explicit reload successfully. Only then does the pending form retire. The original tool call records `Questionnaire cancelled`; the same run continues with that result, not the note or composer draft, and the old interaction endpoint rejects a late answer with `404 EXTENSION_INTERACTION_NOT_FOUND`. The original composer draft remains, and a fresh turn does not advertise the removed tool. No new UI, reload, trust or extension execution policy.

## Verification

Use `git archive dd519dd1ce2b67c2ede4f3a8e967ee42cc792082` and `tar --touch`; stage the pinned `build-inputs/plantuml.jar`. `make build-test IMAGE_TEST=ai-harness:v013-dd519dd1 PLANTUML_OFFLINE=1` and `make typecheck IMAGE_TYPECHECK=ai-harness:v013-types-dd519dd1 PLANTUML_OFFLINE=1` both pass ([build](./receipts/build.log), [types](./receipts/typecheck.log)). The unchanged [Web budget](./receipts/budget.log) passes and all [140 dist paths and hashes](./receipts/web-assets.txt) match [the preceding frozen image](../2026-12-12-interaction-owner/receipts/f18b89a5-web-assets.txt).

[Runner](./run.sh), one worker and zero retries:

- [Focused browser](./receipts/focused.log): 10 passed. Two installed reject/commit cases, two plain installed answer/unload neighbors, two cancellation neighbors and four uninstalled native-declarative-answer profiles. Emitted Server, static Web, mock provider on loopback; no intercepted interaction API.
- [Core and HTTP](./receipts/owners.log): 31 passed, including the direct owner that distinguishes rejected and committed rebuilds.
- [Visual owner](./receipts/visual.log): six passed with unchanged desktop, tablet and mobile references in light/dark. This is not an installed-package state comparison.
- [Disposable overlay](./receipts/probe.log): two passes on `f18b89a5` with only the test overlaid before start; separate from the archived build.

Reviewed FR/light 320 and EN/dark 1440 across [FR pending](./captures/fr-light-320-pending-removal.png), [FR rejected](./captures/fr-light-320-reload-rejected.png), [FR retired](./captures/fr-light-320-request-retired.png), [EN pending](./captures/en-dark-1440-pending-removal.png), [EN rejected](./captures/en-dark-1440-reload-rejected.png) and [EN retired](./captures/en-dark-1440-request-retired.png). The modal and focused note remain legible across rejection, with localized host controls and untranslated author text. On retirement the draft is visible and focused. The cancellation result is visible in the desktop transcript; on the narrow capture it is below the visible transcript (the exact result is established by journal and wire assertions). The reload is driven by test HTTP; these captures do not certify reload feedback in Settings. Device emulation and browser focus are not physical touch or AT speech.

**Disposition:** EXT-01 now has emitted browser evidence for this installed request across a rejected reload, in addition to the prior successful withdrawal. Nonblocking command panels, author-rendered inline tool cards, broader workspace/trust retirement and NEW-03 isolation remain separate and unqualified. No criterion promotion.

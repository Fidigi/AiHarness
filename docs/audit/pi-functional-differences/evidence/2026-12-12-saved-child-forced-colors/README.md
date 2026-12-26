# Keep the saved child preview distinguishable from keyboard focus

**Bounded VIS-10 / PAR-01 evidence.** The existing Family owner marks the exact saved child shown in the read-only preview with `aria-current="true"` and the localized In panel caption. The selected background is flattened in Chromium forced colors. The lazy `subagent-panel.css` adds a 3 px `ButtonText` inline-start edge in that mode for the current saved-child button only. No ordinary-mode selector, accessible name, preview ownership, run policy or workspace admission changes.

## Exact boundary

The four existing saved-child Details/Parent profiles use the emitted Server, disposable trusted fixture workspace and mock provider. After restart, the unselected summary has no marker. Preview the exact saved child, reopen Family, then Tab to its Close button. The marker remains on the saved row while keyboard focus is on Close. Escape dismisses only Family, restores focus to its launcher and preserves the preview, exact parent route and unsent Unicode draft. Through that checkpoint the browser issues one child history GET with `limit=80` and exact `expectedCwd`/`expectedParentId`, with no child lease. The existing separate Details/Parent steps still take the exact child's lease, return to the unsent parent draft and do not dispatch another run.

| Locale / configured theme / viewport | Predecessor | Candidate |
|---|---|---|
| FR / light / 320×640 | [Before](./captures/fr-light-320-before.png) | [After](./captures/fr-light-320-after.png) |
| EN / dark / 390×844 | [Before](./captures/en-dark-390-before.png) | [After](./captures/en-dark-390-after.png) |
| EN / light / 1440×900 | [Before](./captures/en-light-1440-before.png) | [After](./captures/en-light-1440-after.png) |
| FR / dark / 1440×900 | [Before](./captures/fr-dark-1440-before.png) | [After](./captures/fr-dark-1440-after.png) |

All four reviewed pairs use Chromium's same emulated system palette; dark is the app preference, not a second OS high-contrast color scheme. The inline marker is visible apart from the Close outline. The 320 px French heading and In panel caption remain truncated, and the child pane obscures the Family panel's lower edge in both captures. This is not a full narrow stacked-panel layout, physical touch, or AT-speech qualification. Side links, active runtime child buttons and the main-route marker are untouched.

## Freeze and failure attribution

`322d7cdb450ca430841298ab3c36f6ee70839d8f`, `ai-harness:v013-322d7cdb`, image `sha256:035bc0582b535e2e676f30157e3ce559255faaf5011f823406bbe77b211eab16`. Extract `git archive 322d7cdb` using `tar --touch`; stage the existing pinned offline `build-inputs/plantuml.jar`. `make typecheck IMAGE_TYPECHECK=ai-harness:v013-322d7cdb PLANTUML_OFFLINE=1` builds the image and passes workspace/parity types. The unchanged product guard gives **184,316 B** eager against **184,320 B**, 49 JS chunks, 140 built asset paths.

- Two separate overlays on `7f8d2fab`'s image (`sha256:6a6ea90ecf52a9c8015a7191594b251820562716011334d96eb401cd315d5071`) copy the test and [historical Family config](./family-live.config.ts) to `/app/e2e/` in fresh unstarted containers. Run `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test --config=e2e/family-live.config.ts e2e/subagent-lifecycle-live.spec.ts -g 'saved child details return' --workers=1 --retries=0 --reporter=list`. The initial oracle expected focus to move on open and failed in all four cases. Keyboard opening retains focus on the launcher; the corrected diagnostic Tabs to Close, then fails all four on **0 px vs 3 px**. The first failures are focus-oracle evidence, not marker failures.
- The frozen candidate uses the [runner](./run.sh), standard config and the unchanged emitted child fixture, one worker and zero retries. Four focused profiles and seven related browser cases pass (shared preview and six real-PTY dock cases). Three source HTTP child-lifecycle cases pass separately. The title auxiliary server belongs only to the predecessor diagnostic config; it does not serve the child fixture.
- The ordinary standard-host child-agent gallery is **0/6 on both images**. [All six actual frames are byte-identical across the two runs](./receipts/ordinary-comparison.txt), but not to the existing references. The reviewed current frames retain named Details/View in panel and a Stop only on the running card; the references show the older child-only panel and shell. The failures range from 22,323 to 57,924 Playwright diff pixels. This is separate reference drift, not a passed gallery or a forced-colors regression. No reference, mask or tolerance was changed.

No criterion status changes. Ordinary gallery reconciliation and the short French stacked-pane layout remain independent work.

# Fresh AiHarness / Pi Web pairs: Markdown preview from a saved conversation

**Bounded QA-01 / VIS-05 / VIS-07 / VIS-09 observation.** The [same two pinned images as the idle comparison](../2026-12-13-fresh-idle-composer-pairs/README.md) serve AiHarness `328e53392dea650a98686b20e49573964f359ce1` (emitted Web and Server) and Pi Web `2ca2638e95d3381ae7f4a6404a63b09f031be2f3` (`0.21.0`, Next development mode with offline font fallback). No product, trust policy, pin or baseline edits. All accounts, files and journals are synthetic; containers have no host mounts, no published ports and no external network. The native fixture administrator admits only `/audit-fixture/project` once in the disposable trust store; the receipt shows the same exact `decisionPath` and `inherited: false`. All browser profiles log in as the non-admin fixture user. Opening a link is not itself a trust action, as the [untrusted refusal](./native/untrusted-desktop-light.png) shows.

The [audit driver](./files-pair.mjs) opens the saved assistant's `README.md` link in each application. It matches Preview rather than comparing default Source against Preview: explicitly select Preview where needed, then assert the pressed mode, the same heading, paragraph and literal Unicode code line, exact file-read request and unchanged conversation route. In each checked frame the document has no horizontal overflow. Both applications read the same 212 bytes; final file bytes remain unchanged. No file write or effectful agent POST was observed on the monitored routes, and both loopback provider counters are empty. No intercepted application responses. Neither Edit nor a model/tool action was invoked.

| Profile | AiHarness | Pi Web |
| --- | --- | --- |
| EN/light desktop 1440×900 | [PNG](./native/desktop-light.png) | [PNG](./pi-web/desktop-light.png) |
| EN/dark desktop 1440×900 | [PNG](./native/desktop-dark.png) | [PNG](./pi-web/desktop-dark.png) |
| EN/light phone 390×844 | [PNG](./native/phone-light.png) | [PNG](./pi-web/phone-light.png) |
| EN/dark phone 390×844 | [PNG](./native/phone-dark.png) | [PNG](./pi-web/phone-dark.png) |

## Reviewed differences

- Desktop keeps file tree, chat and preview jointly visible on both. AiHarness retains exact checkout and path selection and leaves the wider chat column; its measured preview heading box is **487 px** wide, compared with **541 px** in Pi Web. The path/mode header is separate from the file tab in both. AiHarness keeps Mention/Copy/Download at the reader footer; Pi Web has compact header utilities and a visible Edit button. Matching the read task does not imply matching write authority.
- At 390 px, AiHarness retains its Files/Changes tree above normal Preview, whereas Pi Web uses the full-height reader with the explorer hidden. Heading top is **535.1 vs 113 CSS px**; both show the complete fixture, but the native unmaximized view leaves substantially less initial vertical reading space. AiHarness exposes the separate Maximize control; it was not invoked here. Native uses **23.2 px** heading text and Pi Web **25.2 px**; only Pi Web adds a line number in the code sample. Both phones are emulated. No FR pair, real zoom, keyboard occlusion, hidden-panel retirement or source/diff/edit qualification.
- The scoped reader comparison complements the [old default-mode captures](../2026-12-06/README.md) and [native-only reader controls](../2026-12-10-reader-controls/README.md). It neither implements a new layout nor qualifies the combined workspace journey.

## Attempts and replay

Use the image and isolation instructions in the [idle comparison](../2026-12-13-fresh-idle-composer-pairs/README.md#separate-attempts-and-replay), with `--init` and this driver at `/tmp/files-pair.mjs`; pass `native` or `pi-web` as the sole positional argument. Start fresh containers for each run. The profile statuses and exits are summarized in [verification](./receipts/verification.txt); raw logs, image/exit states, measurements and final-to-attempt driver patches are in `receipts/`.

1. Initial native **0/4**: desktop cannot invoke the phone-only named Workspace explorer button; on phone no README row is available without trust. Initial Pi Web **2/4**: the observer incorrectly flagged the `get_tools` inventory RPC in both phone profiles. The pinned switch case reads tool definitions/active names without dispatch.
2. Use the same transcript link and classify `get_tools` explicitly. Pi Web **4/4**; native **0/4**, since the link opens an Explorer that says **“Trust this workspace to access files.”** No content read. This is a real native trust boundary, not a Preview selector defect.
3. Explicit consent with the ordinary synthetic web credential returns **403**; native **0/4**, including the three subsequent unadmitted checks. Pi Web **4/4**, with the file read bound to the exact saved session. No authority bypass.
4. Final fixture-only administrator makes the single exact setup admission, then exits the browser context. Native **4/4**, Pi Web **4/4**, both exit 0. No trust writes in the browsing journey. The earlier attempts remain separate from this retained comparison.

[Checksums](./SHA256SUMS). No criterion promotion and no whole-product/Pi Web qualification.

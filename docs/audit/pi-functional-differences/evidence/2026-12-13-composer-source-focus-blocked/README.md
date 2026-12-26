# Blocked: focus outline crosses the first composer scope row

**VIS-03 / VIS-10 remain PARTIAL.** The [settled disclosure journey](../2026-12-13-composer-scope-disclosure/README.md) preserved keyboard access but visually exposed an overlap at EN/light 1024×768. A [test-only geometry assertion](./geometry.patch) on frozen `ea906072` fails **0/1**: after native keyboard Enter on the exact focused summary, the computed lower edge of the outline is **590.8125 CSS px**, and the revealed scope group starts at **585.8125 CSS px**. The [capture](./overlap.png) shows the lower outline crossing scope text. This is a targeted standard Chromium result with intercepted APIs, not AT or a device claim. The previous lot's EN/FR light/dark captures remain independent; there is no replacement candidate to review in those profiles.

| Proposal | Docker outcome |
| --- | --- |
| `79124523`: inset for composer scope summaries | Frozen build, **184,334 B** eager |
| `2ac58a14`: 5 px clearance below the outer summary | Frozen build, **184,329 B** eager |
| [Narrow 3 px inset](./narrow.patch) | Vite/budget overlay, **184,325 B** eager |
| [Source group gap in rem](./gap.patch) | Vite/budget overlay, **184,335 B** eager |
| [Top margin shorthand](./margin.patch) | Vite/budget overlay, **184,335 B** eager |
| [Narrow 4 px inset](./inset4.patch) | Vite/budget overlay, **184,335 B** eager |
| [Logical block-start margin](./lead.patch) | Vite/budget overlay, **184,340 B** eager |

Both frozen proposals used `git archive` and `tar --touch`, the pinned offline PlantUML jar (`71972b58fe9208a78bbed614c806042b8404ca5f24022581d986bd9a1cc9463e`) and `make typecheck PLANTUML_OFFLINE=1 IMAGE_TYPECHECK=ai-harness:v013-<commit>`. They failed the Web bundle-budget stage (process exit 1, Make exit 2); no type or browser candidate was admitted. The five CSS-only probes replaced only `agent.css` in separate network-none `ai-harness:v013-ea906072` containers before running `node --no-maglev /app/node_modules/vite/bin/vite.js build && node --no-maglev scripts/check-bundle-budget.mjs` in `/app/packages/web`. These are asset probes, not frozen type or browser passes. The unchanged cap is **184,320 B**; closest exceeds it by 5 B. Separate logs and exits are under `receipts/`.

The blocked geometry assertion and CSS experiments were withdrawn. `56006553` restores the complete `a6de58be` tree byte for byte before this ledger entry. No relaxed cap, outline suppression, product regression assertion committed, or scope/policy change. Do not treat the measured defect as fixed or the existing disclosure pass as covering it. The next independent lot is the canonical pane gate on the newer settled candidate.

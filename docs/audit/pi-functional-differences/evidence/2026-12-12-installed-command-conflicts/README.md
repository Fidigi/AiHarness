# Installed command alias ownership — EXT-01 (bounded)

Candidate `2630a5ad6cbe0292e899e4fc9d0762fe5664fc9b` ([Docker image](./receipts/2630a5ad-image.txt)) adds two test cases to the [native browser boundary suite](../../../../../e2e/interaction-live-boundary.spec.ts), with no product change. The [Core registry test](../../../../../packages/core/src/extensions/extension-registry.test.ts) already covered kind-specific precedence and unload. This lot verifies the previously unqualified emitted Server catalogue, browser selection and HTTP dispatch for two colliding project packages.

Two disposable local packages have distinct sources and the same `registerCommand` name. They are installed beta first, alpha second. Core's existing source ordering supplies `collision-proof:1` (alpha) and `collision-proof:2` (beta), not installation order. The reload commits and surfaces the collision diagnostic; the ambiguous bare name returns 404. The composer palette exposes both names and owners; desktop ArrowDown/Tab and the narrow viewport's pointer selection stage the exact selected command and keep composer focus. Submitting sends the exact argument to the selected owner. With both packages unchanged, another executable reload preserves the alias mapping. Removing alpha and explicitly reloading clears the diagnostic, restores beta under `collision-proof`, and retires both old numbered aliases (HTTP 404). The conversation route stays fixed and Server state shows no model run, journal message or component. The test only uses the fixture's existing trusted disposable root and loopback transport.

| Profile | Both owners | After removal and reload |
|---|---|---|
| EN / dark / 1440 × 900 | [Two aliases](./captures/en-dark-1440-aliases.png) | [Beta only](./captures/en-dark-1440-remaining.png) |
| FR / light / 390 × 844 | [Two aliases](./captures/fr-light-390-aliases.png) | [Beta only](./captures/fr-light-390-remaining.png) |

In both reviewed profiles the suggestions fit above the focused composer and show the literal author names. The localized offline banner is from the network-none environment; real requests still travel through loopback. The narrow profile uses a mouse pointer; this is not physical touch or OS-keyboard evidence.

## Verification

- Repository [build](./receipts/2630a5ad-build.log) and [typecheck](./receipts/2630a5ad-typecheck.log) from the frozen archive with pinned offline PlantUML.
- Two [focused browser cases](./receipts/2630a5ad-focused.log), four [interaction neighbors](./receipts/2630a5ad-neighbors.log), [63 registry/HTTP cases](./receipts/2630a5ad-owners.log) and [84 loader cases](./receipts/2630a5ad-loader.log). The owner invocation's `module-loader.test.ts` selector matched no file; loader coverage is from the separate `module-entry-resolution.test.ts` and `module-manifest.test.ts` invocation.
- [Unchanged visual tests](./receipts/2630a5ad-visual.log) used the existing unexposed Docker bridge. The native browser and owner runs used `--network none`. All [140 Web dist paths and hashes](./receipts/web-manifest-comparison.txt) equal `5177538a`; [budget](./receipts/2630a5ad-budget.log) passes at the identical 184,318 / 184,320 B eager gzip.
- The first [overlay](./receipts/overlay.log) verified exact catalogue and dispatch before strengthening palette selection; the [selection overlay](./receipts/selection.log) verified the final selection path. Both pass and are distinct from the frozen run. [Runner](./run.sh) and [checksums](./SHA256SUMS) bind the evidence.

This qualifies a same-project command collision and native alias withdrawal with a refreshed catalogue. It does not cover dispatch from a stale browser catalogue, concurrent reload switching, every contribution type, cross-workspace/trust retirement, or richer Web execution. EXT-01 remains PARTIAL.

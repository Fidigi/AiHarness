# Full locked model identifier in Sources — not retained

VIS-03 remains **PARTIAL**. The previously [verified Sources read](../2026-12-11-locked-model-sources-verified/README.md) exposes the lock and tool-capability reason, but the disabled model input can truncate a long identifier. The [test-only overlay](./baseline.patch) on `ebd30ed1` fails in all four profiles: the model Sources row shows the lock but not the exact effective ID ([baseline](./receipts/baseline.log)). The probe reuses the saved-session catalog fixture and checks the visible identifier and its scope, panel bounds, unchanged name, draft and Send, one explicit scoped read and no writes.

| Docker candidate | Exact eager gzip | Outcome |
| --- | ---: | --- |
| `380e8a54` | 184,331 B | [Build rejected](./receipts/380e8a54-build.log) |
| `1cb542555fa7b215aa5a6b69966ab26466dde6f2` | [184,315 B](./receipts/1cb54255-budget.log) | [Build](./receipts/1cb54255-build.log) and [types](./receipts/1cb54255-typecheck.log) pass. Adding the ID to **all** model Sources rows changes two existing unlocked mobile defaults references: 127 pixels in [light](./rejected/mobile-light-diff.png), 126 in [dark](./rejected/mobile-dark-diff.png). The [defaults command](./receipts/1cb54255-defaults.log) stays failed (3 pass, 2 fail), with no reference update. |
| `b920cd5c` | 184,334 B | [Locked-only change rejected](./receipts/b920cd5c-build.log) |
| `cc4ba9b0` | 184,321 B | [Single-string Sources labels rejected](./receipts/cc4ba9b0-build.log) |
| `9c99a8fc` | 184,329 B | [Composer value separator rejected](./receipts/9c99a8fc-build.log) |
| `8475b48c` | 184,321 B | [Short locked model row rejected](./receipts/8475b48c-build.log) |

The cap remained 184,320 B. The [admitted diagnostic image](./receipts/1cb54255-image.txt) passed [eight scoped cases](./receipts/1cb54255-focused.log), [eight responsive controls](./receipts/1cb54255-responsive.log), [three native neighbors](./receipts/1cb54255-native.log), [33 owner checks](./receipts/1cb54255-owners.log) and [eight other unchanged visuals](./receipts/1cb54255-visual.log). The rejected lock-only builds did not reach browser or typecheck. `780cab48` restores the exact owner and test bytes of `68b51d9e`; no product change or promotion is retained.

| Diagnostic Chromium profile | Visible Sources row |
| --- | --- |
| FR/light 320×640 | [Wraps onto three lines after scrolling the options panel](./rejected/fr-light-320-sources.png); [reduced viewport](./rejected/fr-light-320-reduced.png) |
| EN/dark 390×844 | [Wraps onto two lines](./rejected/en-dark-390-sources.png); [reduced viewport](./rejected/en-dark-390-reduced.png) |
| EN/light 1440×900 | [Full value beside exact `notes.md` reader](./rejected/en-light-1440-sources.png) |
| FR/dark 1440×900 | [Full value beside exact `notes.md` reader](./rejected/fr-dark-1440-sources.png) |

Only the synthetic locked cases assert the long ID. The separate native tests do not qualify an environment-locked identity on an emitted Server. No AT, physical keyboard or Pi Web equivalence claim. The [runner](./run.sh) uses the frozen repository image and one Chromium worker with zero retries. [Checksums](./SHA256SUMS) bind receipts and captures.

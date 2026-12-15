# Hide the Sidebar during a pending Files import above the live desktop dock

**Frozen test candidate:** `0918150a2be94ecff674907cfd2bc4e4fcaf7d70`; test image `sha256:c40763300376d65de9a2ead37d5dc7f3195ecb5b92298288c29de754fdcc7a8d`. VIS-05, VIS-09, VIS-10 and QA-01 remain PARTIAL. The [previous pending Files lot](../2026-12-11-dock-pending-files/README.md) verified the pending placeholder in the visible Sidebar, not the handoff out of it. No production or golden changes; [all 140 emitted Web paths and SHA-256 digests](./receipts/web-manifest-comparison.txt) match `74ac498f`.

## Verification

- `e2e/terminal-lifecycle-live.spec.ts` uses the emitted Server, compiled Web, disposable checkouts and a real PTY. While the Files JS request is held, `Ctrl+Shift+S` moves the existing loading region from the sidebar portal to its standalone fallback. The focused draft (including the final `!`) stays intact. The browser center-hit-tests the editor, Send and Cancel above the dock without automatic scrolling or activation. Cancel is available, not pressed. There are zero `review.txt` content GETs while loading; the original connected xterm still displays its `TAIL_OFFLINE` marker.
- Releasing the held request mounts the actual standalone explorer and reader. Clicking `review.txt` selects the exact file; showing the Sidebar again moves the explorer back but retains the focused reader tab and source. There is one content GET, no agent/command start, no new terminal during this handoff, and no change of conversation address. The same xterm also supplies the later existing maximize/restore witness. This verifies the completed handoff, not instantaneous xterm column counts while layout changes.
- Frozen [build within unchanged budget](./receipts/0918150a-build.log), [typecheck](./receipts/0918150a-typecheck.exit), [two native PTY lifetimes](./receipts/0918150a-native.log), [four selected optional Files cases](./receipts/0918150a-assets.log), [50 owner tests](./receipts/0918150a-owners.exit), [13 terminal-control cases](./receipts/0918150a-controls.exit), [five conversation neighbors](./receipts/0918150a-models.exit), and [eight no-update visual controls](./receipts/0918150a-visual.exit) passed. The [pre-freeze overlay](./receipts/probe.log) on `74ac498f` separately exited 1 with a worker SIGSEGV before a desktop test body result; it is not a layout failure or evidence of a native crash fix.

## Visual review

| Profile | Native progression | Findings |
| --- | --- | --- |
| EN/dark 1280 × 900 | [Pending with Sidebar](./captures/desktop-pending-files-dock.png) → [pending without Sidebar](./captures/desktop-pending-files-sidebar-hidden.png) | Loading and Cancel move from the Sidebar to the top of the right-hand fallback; the focused editor and Send remain above the independent terminal. |
| EN/dark 1280 × 900 | [Loaded without Sidebar](./captures/desktop-loaded-files-sidebar-hidden.png) → [Sidebar restored](./captures/desktop-files-dock.png) | Explorer and reader initially share the right column; the tree returns to the Sidebar without replacing the selected source. The draft stays legible, with a more compact Send as Chat narrows. |
| FR/light 390 × 900 | [Separate ready reader and dock](./captures/fr-light-390-files-restored.png) | The phone stacks the open file and terminal after maximize/restore. This is a ready-state regression, not the desktop loading handoff. |

Pinned Pi Web `0.21.0` [desktop dark](../2026-12-06/pi-web/captures/desktop-dark-files.png), [desktop light](../2026-12-06/pi-web/captures/desktop-light-files.png) and [mobile light](../2026-12-06/pi-web/captures/mobile-light-files.png) show the ready right-hand reader and compact file header, without a matched pending JS import over a live terminal. This evidence does not cover FR desktop or phone pending imports with the dock, Cancel activation during reparenting, or speech/physical input.

Freeze with pinned offline PlantUML, `make build-test IMAGE_TEST=ai-harness:v013-0918150a PLANTUML_OFFLINE=1` and `make typecheck`. See [commands](./run.sh), [PTY config](./terminal-dock.config.ts) and [checksums](./SHA256SUMS).

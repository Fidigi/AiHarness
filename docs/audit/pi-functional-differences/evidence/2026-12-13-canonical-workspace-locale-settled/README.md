# Canonical workspace and Settings locale owners on the settled archive-search candidate

**Bounded QA-01 / VIS-10 evidence.** The previous canonical [workspace](../2026-12-12-workspace-owner/README.md) and [locale](../2026-12-12-locale-title-owners/README.md) witnesses ran on different earlier candidates. This lot runs both whole owners on the same frozen `328e53392dea650a98686b20e49573964f359ce1` as the [parallel archive search](../2026-12-13-parallel-archive-search/README.md), without changing either spec or runner. Separate containers report the same image ID, `sha256:2bbc51bd4645e1e0b8da7c9502495cd6bbd5bf593abc519db3f30c03d80fa086`, matching the candidate's existing frozen build/types receipt.

| Owner | Native Chromium results | Accounting and export | Reviewed frames |
| --- | --- | --- | --- |
| `workspace` | **17/17**, retry 0 | [Phases](./workspace/e2e-suites.json) · [container](./workspace/e2e-container.json) · [accounting](./workspace/e2e-accounting.json) · [export](./workspace/e2e-export.json) | Palette import refusal [EN/light desktop](./captures/palette-refused-en.png) · [FR/light desktop](./captures/palette-refused-fr.png) |
| `locale` | **11/11**, retry 0 | [Phases](./locale/e2e-suites.json) · [container](./locale/e2e-container.json) · [accounting](./locale/e2e-accounting.json) · [export](./locale/e2e-export.json) | Pending Sidebar [EN/light desktop 1280](./captures/sidebar-pending-1280.png) · [EN/light phone width 390](./captures/sidebar-pending-390.png) |

Workspace covers actual lazy JS/CSS delay and refusal, exact file-link handoff, retirement on route/session/workspace change, and palette cache/focus lifetimes. In the two refusal frames the localized warning and Close are visible apart from the focused editor and its unchanged draft. Locale covers EN/FR lazy dictionaries, refusal/recovery, no stale Settings mount/focus after navigation, and the independent pending-Sidebar control. The latter screenshots are English while Sidebar is pending; the editor remains focused at both widths. The French Settings assertions are not a French screenshot of that state. The [same candidate's separate EN/dark and FR/light review](../2026-12-13-parallel-archive-search/README.md) covers a different journey, not dark-mode or bilingual phone visual qualification for these two owners.

## Replay and limits

Use separate `git archive 328e5339` extracts (`tar --touch`) for each owner. Stage `build-inputs/plantuml.jar` with SHA-256 `71972b58fe9208a78bbed614c806042b8404ca5f24022581d986bd9a1cc9463e`, then run once per archive:

```sh
# owner=workspace or owner=locale
make test-e2e IMAGE_TEST="ai-harness:v013-$owner-328e5339" \
  CONTAINER_PREFIX="aih-$owner-328e5339" PLANTUML_OFFLINE=1 \
  E2E_ARGS="--suite=$owner" \
  E2E_DOCKER_ARGS='--network aih-v013-composer-2057 --init --shm-size=1g'
```

[Verification script](./verify.mjs) checks the fresh archive's invocation join, image ID, phase/case/export states, and required native reports. Both Make commands exit 0 with zero missing, unreported, unexpected, skipped or flaky cases and zero baseline updates. Raw logs and native reports are compressed in the owner directories. Both owners serve built assets with intercepted APIs and loopback fixtures, not a combined emitted-Server journey or a live provider. No failed test command in this lot; older failed owners/aggregates retain their original dispositions. This does not requalify `pane` on `328e5339`, cover every settled owner, or supply fresh Pi Web pairs, AT speech or physical-device evidence. [Checksums](./SHA256SUMS) bind these bounded witnesses; criterion statuses are unchanged.

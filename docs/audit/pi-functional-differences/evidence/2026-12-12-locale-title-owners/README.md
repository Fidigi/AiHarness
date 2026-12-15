# Canonical Settings locale and session-title owners — 2026-12-12

QA-01 requires green candidate-bound owner checks, fresh paired Pi Web review with native deviations, the combined journey in §10, plugin-present/plugin-absent evidence, and separate API/CLI/browser receipts with failures reconciled. This lot supplies two independent browser receipts and repairs a test selector; it does not close QA-01 or change product code.

| Frozen commit | Docker test image ID | Owner | Accounting / export |
|---|---|---|---|
| `3e44ebca0ae7886a9599bb3712238bd1b2ffec3f` | `sha256:679983c7d198f575e6141065bd171b73348e1f9f13ed9ad19c36ec50199d8a44` | `locale` | 11 expected, zero other dispositions, complete required export; Make 0 |
| `3e44ebca0ae7886a9599bb3712238bd1b2ffec3f` | Same | `title` | 0 expected, 2 unexpected, complete required export with both failure records; container 1 / Make 2 |
| `7f8d2fab5d4e81502fa9edd47ddaf3765ee681b5` | `sha256:6a6ea90ecf52a9c8015a7191594b251820562716011334d96eb401cd315d5071` | `title` | 3 expected, zero other dispositions, complete required export; Make 0 |

## Commands and failure attribution

Each Make run used a separate `git archive` extract (`tar --touch`) with the pinned offline `build-inputs/plantuml.jar` (`71972b58fe9208a78bbed614c806042b8404ca5f24022581d986bd9a1cc9463e`). The builder checked the JAR. `owner` is `locale` or `title`, and `rev` is the abbreviated commit:

```sh
make test-e2e IMAGE_TEST="ai-harness:v013-$rev-$owner" \
  CONTAINER_PREFIX="aih-3e44ebca-matrix-$owner" PLANTUML_OFFLINE=1 \
  E2E_ARGS="--suite=$owner" \
  E2E_DOCKER_ARGS='--network aih-v013-composer-2057 --init --shm-size=1g'
# The candidate title run used CONTAINER_PREFIX=aih-7f8d2fab-title.
make typecheck IMAGE_TYPECHECK=ai-harness:v013-types-7f8d2fab PLANTUML_OFFLINE=1
```

The predecessor title cases both stopped before subscribing: exact title text matched the owned row label and the hidden menu title. The first diagnostic overlay instead matched the exact `href`, but that also matched the row's explicit new-tab menu item; all three cases failed in setup. The corrected test selects only the row's principal anchor for the exact session and cwd. No timeout or existing subscription assertion was relaxed. Both diagnostics copied only the test file into separate unstarted predecessor-image containers and ran `node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test --config=e2e/session-title-production.config.ts --workers=1 --retries=0 --reporter=list`; the second overlay passed 3/3. The canonical Make replay was separate and used no overlay or snapshot update. The frozen candidate typecheck passed and all 140 Web dist path/hash pairs match the predecessor. No application source or visual reference changed.

## Reviewed scope

- **Settings locale:** The canonical owner serves real Web assets via Vite preview with controlled test fixtures, including asset delay and refusal. It exercises EN/FR language changes, pending and refused language loading, and independent Settings and chat input. The [1280 px](./captures/sidebar-pending-1280.png) and [390 px](./captures/sidebar-pending-390.png) light captures are the English pending Sidebar state with focus on the composer; they are not French or dark visual pairs.
- **Session title:** The emitted Server owns a disposable workspace and publishes metadata plus a compaction notice from a registered test command, without intercepted SSE or a model prompt. The retitle cases preserve the exact route, one SSE connection, Unicode draft, focus and caret. The navigation control separately observes retirement of the old request. In the [EN dark 1440 px](./captures/metadata-draft-en.png) and [FR light 390 px](./captures/metadata-draft-fr.png) frames, the new title, author-supplied notice and unsent draft remain visible. The desktop Sidebar title is truncated but the conversation heading is not. Caret continuity comes from the test assertion, not the screenshot. These are browser viewports, not physical touch or assistive technology.

The green title replay reconciles only this selector regression. Neither result repairs the historical root/aggregate failures, supplies a complete settled matrix, or qualifies shared tabs, archive, or the combined narrow journey.

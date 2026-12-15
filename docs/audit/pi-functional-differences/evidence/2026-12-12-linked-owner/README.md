# Canonical linked-directory owner on the Files-mode candidate

Candidate `458582e268a17562067ed6a7517e569a9be66ade`, frozen image `sha256:77d52079f429586ae21781e3e992525b79b16174f21287530fd8b45f72982159`. No new product change. Distinct from the [failed progress preparation](../2026-12-12-progress-build-blocked/README.md) on the same image.

From `git archive 458582e2` extracted with `tar --touch` and the pinned `build-inputs/plantuml.jar`:

```bash
make test-e2e IMAGE_TEST=ai-harness:v013-458582e2-linked \
  CONTAINER_PREFIX=aih-458582e2-matrix-linked PLANTUML_OFFLINE=1 \
  E2E_ARGS='--suite=linked' \
  E2E_DOCKER_ARGS='--network aih-v013-composer-2057 --init --shm-size=1g'
```

[Make log](./receipts/make.log.gz), [accounting](./receipts/e2e-accounting.json), [native report](./receipts/playwright.json.gz), and [export](./receipts/e2e-export.json): **45 expected, zero missing/flaky/skipped/unexpected**, one Chromium worker, zero retries, native/Make/final exit 0. Required reports copied and zero updated baselines. There are two separate owning scopes in this run:

- Eleven `linked-directories.spec.ts` cases use the actual native Server and disposable files. Four desktop/mobile light/dark profiles exercise exact read-only consent, scoped browsing, reload and revocation. Other cases cover replaced targets, stale reads and focus, and existing trust/consent separation. This does not grant Git/tools/execution authority or add file mutation support.
- Thirty-four `linked-modal-boundary.spec.ts` cases use real built assets and deliberate interception to exercise loaded, delayed, rejected and retired import/focus lifetimes. Reviewed native report attachments [Sidebar dismissal](./captures/sidebar-delayed-js-1.png), [pane recovery](./captures/panel-failed-js-1.png), [newer composer focus](./captures/sidebar-stale-focus-1.png), and [newer Files control focus](./captures/panel-consent-focus-1.png). These EN/light desktop terminal-state captures show the actual current focus after each path, not the former intermediate modal. They do not prove emitted-Server file authority, a fresh FR/mobile visual pair, or phone/AT input.

**Disposition:** the complete linked owner is accounted for on this exact candidate. Keep the 11 native and 34 intercepted cases distinct. This is not a full QA-01 matrix, fresh Pi Web pair or whole-product qualification. No criterion promotion.

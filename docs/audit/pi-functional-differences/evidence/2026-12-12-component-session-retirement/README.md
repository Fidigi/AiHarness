# Keep installed native command components bound to their exact session

Candidate `6381c4e41ea62df5f8a025089c5e36d6c1408650`, Docker `ai-harness:v013-6381c4e4`, [exact image ID](./receipts/image.txt). Test-only change to `e2e/interaction-live-boundary.spec.ts`. The owning source-HTTP test already covered component cancellation on session deletion. The installed browser scenario covered browser reload and package withdrawal, but not navigation away from the owner while its component was live, followed by deletion of that owner.

## Exact boundary

Keep a Unicode draft in A. In the same disposable checkout open independent session B (empty editor), invoke its installed command and send one key to advance the native frame to `HEADLESS_COMPONENT 1`. Browser Back returns to A's exact route and draft without showing B's component. Canonical B state still has the same frame ID and output: leaving a route did not terminate that work. Delete only B through the native authenticated session endpoint. It reports one deleted session; the pending command replies with `status: cancelled` and late component input on B is `404`. A keeps its draft and no component; the existing A checks retain zero model dispatch and zero journal messages. Four invocations account for four disposals in each installed variant: completion, direct cancellation, B deletion and executable withdrawal. This introduces no product behavior or expanded trust.

## Verification

Freeze with `git archive 6381c4e4` and `tar --touch`; stage the pinned `build-inputs/plantuml.jar`. `make build-test IMAGE_TEST=ai-harness:v013-6381c4e4 PLANTUML_OFFLINE=1` and `make typecheck IMAGE_TYPECHECK=ai-harness:v013-types-6381c4e4 PLANTUML_OFFLINE=1` pass. The [receipts](./receipts/) include original exit codes and gzip-compressed stdout/stderr. [Web budget](./receipts/budget.log) passes and all [140 dist paths and hashes](./receipts/web-assets.txt) match [the preceding frozen product](../2026-12-12-rejected-questionnaire-reload/receipts/web-assets.txt).

[Runner](./run.sh), isolated Docker network-none, one worker and zero retries:

| Invocation | Result |
|---|---|
| `focused` ([log](./receipts/focused.log.gz)) | Six browser passes: two changed installed package cases, one existing non-package component, two collision cases and declarative form control. Static Web with real emitted Server and its native local package. |
| `visual` ([log](./receipts/visual.log.gz)) | Six unchanged light/dark desktop, tablet and mobile process/form references. This is not a component-state snapshot test. |
| `owners` ([log](./receipts/owners.log.gz)) | Exit 1: six Core cases pass. Both selected HTTP cases fail before their component assertions (`undefined` mock `.calls`, and `.mockImplementation is not a function`). The filtered invocation excludes the earlier per-file cases that install the mock provider spy. Keep the failed filtered invocation separate. |
| `whole-owners` ([log](./receipts/whole-owners.log.gz)) | Same image, all three complete Core/HTTP files: 53 tests pass, including the two previously filtered HTTP cases. This is not a repair of the standalone HTTP fixture dependency. |
| Pre-freeze overlay ([log](./receipts/probe.log)) | Two changed browser cases pass on the `dd519dd1` test image with only their spec overlaid before start; separate from the frozen candidate. |

## Display review

[EN/dark 1440 live](./captures/en-dark-1440-component.png), [EN/dark after delete](./captures/en-dark-1440-deleted.png), [FR/light 390 live](./captures/fr-light-390-component.png), [FR/light after delete](./captures/fr-light-390-deleted.png). The author frame stays inert and wraps at 390px, the input focus ring is visible, the host Cancel label localizes, and A's unsent draft and Send control remain visible after deletion. The narrow profile is a browser viewport, not a coarse-pointer or physical-phone test. Network-none produces the offline banner, but loopback HTTP remains live. The desktop catalogue still shows the deleted peer row at capture time: this test verifies canonical deletion and component retirement, not immediate sidebar refresh after out-of-band deletion.

**Disposition:** EXT-01 has an additional native installed session-retirement witness. This is not workspace/trust retirement in the browser, admitted foreign code, an inline card or a nonblocking panel. No criterion promotion.

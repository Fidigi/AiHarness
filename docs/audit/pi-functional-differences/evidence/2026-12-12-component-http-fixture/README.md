# Focus the two component HTTP cases without relying on earlier cases

Candidate `d66f8f3f9c9c3c69ea27d2b6b58c3e2a5afcad57`, Docker `ai-harness:v013-d66f8f3f`, [exact ID](./receipts/image.txt). Test fixture only, in `packages/server/src/api/extension-execution-http.test.ts`.

The [previous filtered invocation](../2026-12-12-component-session-retirement/receipts/owners.log.gz) failed in both HTTP cases at the mock-provider spy, before testing component behavior. Full-file execution happened to install the spy first in another case and passed. Each component HTTP case now explicitly installs/reuses its `streamChat` spy; the file's existing `afterAll` still restores mocks. The idle case keeps its exact no-model-call assertion, and the model case keeps the exact continuation, Stop and late-input checks. No change to product, provider selection, credentials, component trust, test assertion or deadline.

| Receipt | Outcome |
|---|---|
| [Overlay](./receipts/probe.log.gz) | Eight cases pass on the prior image with only the test file copied before start. Forty-five cases excluded by the `component` filter are not claimed as executed. |
| [Build](./receipts/build.log.gz) and [types](./receipts/typecheck.log.gz) | `git archive d66f8f3f` extracted with `tar --touch`; pinned `build-inputs/plantuml.jar`; `make build-test IMAGE_TEST=ai-harness:v013-d66f8f3f PLANTUML_OFFLINE=1` and `make typecheck IMAGE_TYPECHECK=ai-harness:v013-types-d66f8f3f PLANTUML_OFFLINE=1` both exit 0. |
| [Focused](./receipts/focused.log.gz) and [whole files](./receipts/whole.log.gz) | [Runner](./run.sh), network-none, one worker. Eight selected Core/HTTP passes with forty-five excluded; all 53 cases pass separately without the filter. Failure evidence remains attributed to the old candidate. |
| [Web manifests](./receipts/web-assets.txt) | All 140 paths/hashes match the [previous browser candidate](../2026-12-12-component-session-retirement/receipts/web-assets.txt). No rendering change or new browser result: use the earlier EN/dark desktop and FR/light narrow captures only as separate evidence. |

**Disposition:** the owner-focused invocation can now independently exercise the two native HTTP component cases. EXT-01 and QA-01 remain PARTIAL. No whole-product, fresh Pi Web, richer extension UI or browser trust-retirement claim.

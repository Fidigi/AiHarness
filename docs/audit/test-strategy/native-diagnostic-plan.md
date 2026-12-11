# Prepared GitHub Native Diagnostic — Not Dispatched

> **Status: PREPARED** (2026-12-05). User authorizes preparation only. A push, a reviewed manual execution path and explicit launch permission are still required. Do not dispatch the existing full CI workflow as a substitute for these five focused cases.

## Objective and limits

Investigate the two unresolved outcomes from coverage pilot47504791434:

- CLI fullscreen/skill reload: the original terminal shows `/reload`,then `Command failed.`; its underlying exception is unknown.
- MCP lease browser case: Playwright reports worker `code:null,signal:SIGSEGV` without a causal stack.

The local-host SIGSEGV tolerance **does not apply to GitHub**. Keep assertions,timeouts,quotas,security policy,visual references,runtime flags and native failures unchanged. A clean focused diagnostic is non-reproduction,not a repair or waiver.

This document is the prepared execution/instrumentation protocol,**not an installed workflow or an implemented general-purpose tracing framework**. Review the small private observer/patch and transport before execution. No GDB,core dump,ptrace privilege,new service,token or package is authorized by this protocol.

## Frozen admission and resource budget

1. Pin one explicitly pushed commit/tree;retain the commit,tree,image ID,lockfile/tool versions and hashes of every observer and changed emitted byte. Verify the two owning source files against that checkout before starting.
2. Verify the existing pinned PlantUML input and build **one** normal Make test image,without compiler/runtime mitigation changes. Preserve build output and the original status. A failed build stops before either case command;no rebuild/retry.
3. Run two **serial,fresh containers** on that one image:unit then browser. Runtime containers have2CPU/8GiB,one CI worker and zero retries;browser retains its existing1GiB shared memory and ordinary bridge networking. Unit uses network-none.
4. Outer runtime supervision is600s per command;existing individual30s tests,10s PTY waits,3s MCP idle interval and configured120s web-server startup deadlines stay unchanged. Outer expiry means failed diagnostic containment,not a successful test cancellation.
5. Set one60-minute job ceiling including image setup;no extra shard/matrix or three-pass campaign. Cost is bounded by these two invocations plus one image build,not a prediction of billed minutes.
6. Publish the exact planned case identities and source/profile receipts **before** bodies. These are five selected identities,not an independent full-suite census.

## Exact selected commands inside Docker

Commands execute only after private instrumentation is reviewed and installed into each disposable container. Use the existing collectors for native unit/browser artifacts;never `--rm` before collection. Wrap the following native commands with a supervisor that records the actual child `code` and `signal` on close,not a guessed128+signal decoding.

```bash
# Four existing PTY combinations: regular/fullscreen × skill/prompt.
node node_modules/vitest/vitest.mjs run \
  packages/cli/src/cli/resource-discovery-process.test.ts \
  -t 'genuine PTY' --reporter=default --reporter=json \
  --reporter=/app/.docker/unit-outcomes.mjs \
  --outputFile.json=/app/test-results/unit/vitest.json
```

```bash
# Exactly one original MCP lease scenario;canonical config/server ownership.
node --no-maglev --no-turbofan node_modules/@playwright/test/cli.js test \
  e2e/mcp-resources-live.spec.ts \
  --grep '^retains an MCP connection for the remaining chat view' \
  --workers=1 --retries=0 --reporter=json \
  --output=/app/test-results/native-diagnostic/mcp
```

Use the canonical JSON reporter destination environment and retain-on-failure trace. Do not run Copilot again or regenerate screenshots as part of this native scope. The unit command is deliberately **uninstrumented by V8**:it isolates host/PTY/native ownership and is not equivalent to the original coverage-enabled shard. If the failure doesnot reproduce,this protocol authorizes no V8 variant or additional execution.

## Instrumentation to prepare and review before launch

| Boundary | Required observer / receipt | Constraint |
|---|---|---|
| Supervisor | Start/actual close timestamps,child PID,raw `code`/`signal`,watchdog disposition,container image/OOM/native status | Direct-child evidence only;never infer descendant retirement or a signal from a shell numeric status |
| CLI caught exception | A unique,hash-checked patch in the disposable **emitted** CommandHandler catch records the original error's own-data name/code/status/signal and at most2 cause levels before the unchanged public `Command failed.` handling | No product source change,getter evaluation,exception replacement or retry. At most16 records/128 characters per string field;omit message/stack/env/argv. Counts and bytes are bounds,not a guaranteed secret scrubber |
| CLI descendants | A private opt-in Node child-process observer records spawn/fork ownership and actual close code/signal with monotonically associated IDs | No command arguments,environment or streams in the structured receipt. Propagate only within this diagnostic container;do not alter normal CI or JIT flags. Validate observer completeness rather than assuming every internal fork is intercepted |
| Browser worker | Public Playwright reporter emits selected case begin/end and worker index;supervisor preserves the original process outcome and worker-exit error | Reporter receipt time is not a body-entry witness. Zero duration/absence of an event proves neither body entry nor nonexecution |
| Fixture phases | Private observer records entry/exit of Server start,lease admission,peer close,idle expiry,held run and finally retirement | No sleeps,fault injection or timing changes. Missing observations remain unavailable,not fabricated phase success |

Calibrate these observers with at most **two tiny synthetic processes**,one assertion exit and one intentional SIGKILL,using disposable values only. These are observer checks,not extra product attempts. A calibration failure stops the diagnostic before product bodies. A SIGKILL calibration never counts as a natural crash or SIGSEGV reproduction.

## Artifact and privacy policy

- Retain native JSON/outcomes,original console/first-failure trace,private observer receipts,source/patch hashes and container disposition before removal. Reuse existing regular-file/no-link64MiB-per-file/256MiB-tree/entry/depth bounds;do not expand storage or retention.
- Bound each private structured observer stream to1MiB;on overflow,mark the diagnostic incomplete and stop,without overwriting an earlier failure. Do not call bounded error text secret-free.
- No real accounts,personal credential stores,host mounts,environment dumps or native memory/core dumps. All service traffic stays synthetic or loopback. Existing dependency acquisition is confined to the image/input preparation owners.
- Use existing `contents:read` and three-day per-attempt artifacts. Do not add PR write access,external upload services or new secrets.
- Inspect any raw diagnostic payload before versioning. Version sanitized classifications and hashes,not arbitrary exception/trace contents.

## Stopping and review

- Stop on the first unexpected setup/calibration/assertion/timeout/native/collection failure;the second command then remains explicitly not-run. Retain the exact first outcome. No retry-until-green.
- If both commands complete,report all five native outcomes,observer gaps and profile differences. Their success doesnot clear either original GitHub failure.
- A reproduced native failure with no causal stack remains unresolved. Further GDB/core/debug-image capture requires separate privacy,resource and launch arbitration.
- Diagnostic coverage generation is a **separate** policy from this protocol. A complete failed unit input may now produce labelled coverage while keeping native tests and CI red;missing,pending,inconsistent,unhandled or lost unit-runner evidence still refuses the merge. See [the audit](./AUDIT-1.md).

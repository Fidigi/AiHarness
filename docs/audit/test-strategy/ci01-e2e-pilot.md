# CI-01 — bounded browser-width pilot

**Status: LOCALLY VERIFIED, NOT LAUNCHED (2026-12-13).** The maintainer approved two sequential manual arms, **4 unit + 4 E2E**, then **4 unit + 6 E2E**, within **600 cumulative raw runner-minutes** and **12 concurrent jobs**. This is a new bounded browser experiment, not permission to resume the [stopped unit-width sequence](./ci01-width-pilot.md). No width-8 arm is included.

## Profiles

Use the numeric `browser_partitions=4` reference and, only after it qualifies, `browser_partitions=6`. Keep `unit_partitions=default` and leave `coverage`, `performance` and `reproducibility` off. Numeric browser selection already requires the normal four Istanbul producers and their matching coverage merge. The four stock unit shards, original **68/55/70/70** gates, CI worker/retry and timeout policies, artifact boundaries, and ordinary job/check names are unchanged. Both numeric arms report through `CI-01 comparison result`, with comparison clocks and runner profiles enabled. Ordinary PR/push remains 4+4.

The width-4 reference uses the ordinary browser ownership. Width 6 uses the [frozen §177 assignment](./evidence/ci01-e2e-reestimate-49075664018.json): five native Standard shards, all eight dedicated owners kept whole, and no Standard shard in the `progress` lane. The [local qualification](./evidence/ci01-e2e-pilot-ready.json) verifies 916 identities per layout, including all 707 Standard and 209 dedicated registrations, without running a product browser body.

## Admission and verification

1. The maintainer pushes the executable pilot normally and waits for verified ordinary PR integration. This is not a comparison arm; do not push audit documentation alone to start CI. No assistant push or dispatch.
2. Launch **only numeric browser width 4** on the exact frozen candidate. Record attempt 1 and its actual checkout, tree, artifacts, and native reports. Do not retry a failure. Compare only on the same frozen checkout, with matched runner/runtime provenance. Stop on failure, incomplete or drifted evidence, unsafe resources, deadline, or budget breach.
3. Count all started-job elapsed seconds, including failed jobs. Reserve **318 raw runner-minutes** for width 6, rounded above the §177 high-residual holdout model. Admit width 6 only if the verified width-4 total plus that reserve is at most 600. The reserve is not an enforcement mechanism or a billing estimate. The two-arm median sizing model is **537.98 raw runner-minutes**; neither run's cost is guaranteed.
4. Check immutable checkout/tree/run/attempt, the actual 4 or 6 E2E matrix, unit and merge dispositions, byte digests, native identities and browser owner reports. At most **11 selected ZIPs and one attempt log archive** are needed per arm: four unit producers, up to six browser outputs, and one coverage merge. PlantUML inventory is separate. Follow bounded dual-clock sampling. Preserve any missing or filtered outcomes without treating them as zero.
5. Measure full workflow wall, raw summed job elapsed, critical prerequisite chain and available build/run/export clocks. Require comparable, complete native results over **12,373 unit and 916 browser cases** to interpret a timing difference. No rollout based on a projection, a failed arm, or a badge alone. These two arms do not close the original CI-01 width comparison; width 8 remains unmeasured.

# VSR Sprite Simulation Performance Baseline

## Purpose

This document defines the Phase A browser-performance baseline. It is intentionally
measurement-first: no collision, CCD, sampling, lifecycle, or DTO algorithms are
changed as part of the instrumentation phase.

The current `AuthoritativeSpriteSimulation` already returns solver counters
(`iterations`, `broadphasePairs`, `narrowphaseChecks`, `collisionEvents`,
`ccdIntervals`, `ccdFallbacks`, `ccdIndeterminate`, and `elapsedMs`).
The new recorder in `engine/modules/sprite/performance.js` adds opt-in named stage
timings and generic counters without changing solver decisions.

## Recording contract

- Instrumentation is opt-in (`enabled: true`); disabled recorders execute measured
  functions directly and collect no timing entries.
- Use one recorder per simulation request. Do not share mutable recorders across
  concurrent requests.
- Timings are accumulated as count, total, average, and maximum. The benchmark
  harness should calculate median, P95, and P99 across independent repetitions.
- Counters should be emitted as numbers. Do not serialize live Maps, Workers,
  functions, Sprite instances, or cyclic runtime objects.
- Record browser environment (browser/version, OS, device/CPU, hardware concurrency,
  memory where exposed), build/commit, scenario seed, and whether the path was sync
  or Worker.

## Required stage names

| Stage | Boundary |
| --- | --- |
| `simulation.total` | Whole authoritative simulation call |
| `simulation.broadphase` | Candidate generation for one coordinator iteration |
| `simulation.ccd` | All narrow-phase CCD checks for one iteration |
| `simulation.resolve` | Resolve one collision event and create post-impact segments |
| `simulation.finalSampling` | Build final positions and trajectory end time |
| `worker.serializeInput` | Main-thread input DTO creation |
| `worker.postMessage` | Main-thread postMessage call duration (not Worker queue latency) |
| `worker.execution` | Worker deserialize + solve + result serialization |
| `worker.reviveResult` | Main-thread result DTO revival |
| `sprite.lifecycle` | Lifecycle/phase construction and validation |
| `sprite.lutSampling` | Motion LUT sample-time generation and trajectory sampling |
| `sprite.presentation` | Presentation adapter/projection construction |

Keep `postMessage` call time separate from end-to-end Worker round-trip latency.
The latter includes scheduling and should be recorded as `worker.roundTrip`.

## Required counters

`bodyCount`, `candidatePairCount`, `ccdCheckCount`, `ccdIntervalCount`,
`collisionEventCount`, `broadphaseRebuildCount`, `trajectorySegmentCount`,
`lutSampleCount`, and `dtoBytes`.

For DTO size, use UTF-8 byte length of the JSON representation as a comparable
diagnostic (for example, `TextEncoder` with `JSON.stringify(dto)`). This is not an
exact measurement of browser structured-clone wire size.

## Workload matrix

Run every applicable case in synchronous and persistent-Worker modes using the same
seed and immutable input:

| Scenario | Bodies | Pattern | Primary question |
| --- | ---: | --- | --- |
| tiny | 2 | sparse / few impacts | fixed Worker and instrumentation overhead |
| small | 10 | normal | practical small-scene crossover |
| medium | 25 | normal | scaling |
| large | 50 | normal | broad-phase scaling |
| dense-10 | 10 | dense impact | CCD/event coordinator cost |
| dense-25 | 25 | dense impact | candidate and CCD growth |
| dense-50 | 50 | dense impact | stress behavior |
| static-heavy | 50 | mostly static | static-body filtering efficiency |
| long-trajectory | 50 | long duration | LUT/sample scaling |
| mixed-collider | 50 | widely varying radii | spatial-grid occupancy |
| high-speed | 10+ | high relative speed | CCD correctness and cost |
| impact-chain | 25+ | repeated impacts | coordinator invalidation cost |

## Method

1. Warm each code path before recording (at least 10 unrecorded runs).
2. Run at least 30 measured repetitions per scenario and mode; use identical seeds.
3. Avoid running sync and Worker variants concurrently.
4. Report median, P95, and P99, not only arithmetic mean.
5. Run once without CPU throttling and once with a documented constrained profile.
6. Capture frame-time distribution, Long Tasks, dropped frames, input latency, and
   memory trend in a real browser. Node tests cannot establish browser responsiveness.
7. Compare output parity: collision event ordering/times within the existing accepted
   tolerance, final positions, trajectory segment boundaries, and lifecycle output.
8. Keep correctness and performance results separate. Never trade CCD accuracy for a
   lower benchmark number without an explicit, reviewed tolerance policy.

## Acceptance criteria for Phase A

- Existing tests remain green.
- Instrumentation disabled mode has no timing-entry allocations and no changes to
  simulation outputs.
- Instrumented and uninstrumented runs produce equivalent solver results.
- Every required stage either has a timing entry or is explicitly marked unavailable
  until the corresponding browser integration boundary is instrumented.
- Baseline report includes raw run data, environment metadata, and percentile summary.

## Current limitations

The repository currently contains a focused Node test for Sprite Worker behavior but
no root package manifest or browser benchmark runner. This phase therefore establishes
the recorder and measurement contract. It does not claim browser performance numbers,
and it does not assert that any single stage is the dominant bottleneck before data is
collected.

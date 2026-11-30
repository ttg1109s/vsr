# Sprite Performance Instrumentation — Phase A

Phase A adds opt-in instrumentation only. Collision decisions, CCD subdivision, broad-phase algorithm, trajectory sampling cadence, and Worker selection are unchanged.

## Enable and collect

```js
import { enableSpritePerformanceInstrumentation, getSpritePerformanceSnapshot, disableSpritePerformanceInstrumentation } from './engine/modules/sprite/index.js';
const recorder = enableSpritePerformanceInstrumentation(engine, { maxSamples: 500 });
// Run representative Sprite motions.
console.log(getSpritePerformanceSnapshot(engine));
recorder.reset(); // clear window and counters without disabling
disableSpritePerformanceInstrumentation(engine);
```

The recorder retains a bounded window (default 500 samples per stage) and reports count, total, mean, median, P95, P99, and max. Counters accumulate until reset or snapshot with `{ reset: true }`. Instrumentation is disabled by default and scoped to the engine.

## Timings

- `simulation.total`, `simulation.broadphase`, `simulation.ccd`, `simulation.resolve`, `simulation.finalSampling`
- `worker.serializeInput`, `worker.postMessage`, `worker.execution`, `worker.deserializeInput`, `worker.serializeResult`, `worker.reviveResult`, `worker.roundTrip`
- `sprite.lutSampleTimes`, `sprite.lutSampling`, `sprite.lifecycle`, `sprite.presentation`

Worker results also expose a `profiler.workerTransport` breakdown with serialization/revival durations and JSON byte estimates. The solver's existing profiler is additive and includes stage milliseconds, rebuild counts, segment counts, and final-sampling counts.

## Counters

`bodyCount`, `candidatePairCount`, `ccdCheckCount`, `ccdIntervalCount`, `collisionEventCount`, `broadphaseRebuildCount`, `trajectorySegmentCount`, `lutSampleCount`, and `dtoBytes`.

## Browser baseline harness

Open `tests/browser/sprite-performance-benchmark.html` in a browser served from the repository. It compares synchronous and persistent Worker paths using deterministic scenario presets and downloads a JSON report. It includes 2-Sprite sparse, 10/25/50 normal, 10/25/50 dense, 50 static-heavy, 50 long trajectory, 50 mixed collider, high-speed, and impact-chain scenarios. The report includes warm-up/repetition settings, median/P95/P99 latency, solver stages, candidate/CCD/event counters, DTO bytes, frame-time percentile estimates, estimated dropped frames, Long Task entries, Event Timing data (processing delay/duration) where supported, and periodic JS heap snapshots where the browser exposes them. CPU utilization is not exposed consistently; record externally and run CPU-throttled scenarios.

For meaningful baseline: use the same browser/version and machine, warm up, run enough repetitions, record constrained-CPU results, and avoid comparing runs with different environment settings. This harness is manual and does not claim CI/browser validation.

## Phase A non-goals

Incremental broad-phase, CCD candidate/adaptive refinement, adaptive LUT sampling, DTO compacting/TypedArray, and allocation optimizations remain subsequent phases. Use baseline data to prioritize them.

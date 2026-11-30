import test from 'node:test';
import assert from 'node:assert/strict';
import { SpritePerformanceRecorder } from '../engine/modules/sprite/performance.js';

test('disabled recorder does not collect timing entries and preserves return value', () => {
  let clockCalls = 0;
  const recorder = new SpritePerformanceRecorder({ enabled: false, clock: () => ++clockCalls });
  assert.equal(recorder.measure('stage', () => 42), 42);
  assert.deepEqual(recorder.snapshot().timings, {});
  assert.equal(clockCalls, 0);
});

test('enabled recorder aggregates deterministic timing and counters', () => {
  let time = 0;
  const recorder = new SpritePerformanceRecorder({ enabled: true, clock: () => time });
  recorder.increment('candidatePairCount', 3);
  recorder.increment('candidatePairCount', 2);
  recorder.measure('simulation.ccd', () => { time += 4; });
  recorder.measure('simulation.ccd', () => { time += 6; });
  const result = recorder.finish();
  assert.equal(result.counters.candidatePairCount, 5);
  assert.equal(result.timings['simulation.ccd'].count, 2);
  assert.equal(result.timings['simulation.ccd'].totalMs, 10);
  assert.equal(result.timings['simulation.ccd'].maxMs, 6);
  assert.equal(result.timings['simulation.ccd'].averageMs, 5);
});

test('measure records duration when an operation throws', () => {
  let time = 0;
  const recorder = new SpritePerformanceRecorder({ enabled: true, clock: () => time });
  assert.throws(() => recorder.measure('stage', () => { time += 2; throw new Error('boom'); }), /boom/);
  assert.equal(recorder.snapshot().timings.stage.totalMs, 2);
});

test('measureAsync records duration when a promise settles', async () => {
  let time = 0;
  const recorder = new SpritePerformanceRecorder({ enabled: true, clock: () => time });
  await recorder.measureAsync('worker.roundTrip', async () => { time += 7; return 'ok'; });
  assert.equal(recorder.snapshot().timings['worker.roundTrip'].totalMs, 7);
});

import { performance } from 'node:perf_hooks';
import { SpriteSimulationCoordinator3D } from '../engine/modules/sprite/SpriteSimulationCoordinator3D.js';
import { MotionLUTPlayer } from '../engine/modules/sprite/MotionLUT.js';

const REPEATS = Number(process.env.SPRITE_MOTION_BENCH_REPEATS ?? 5);
const WARMUP = Number(process.env.SPRITE_MOTION_BENCH_WARMUP ?? 1);
const TICKS = Number(process.env.SPRITE_MOTION_BENCH_TICKS ?? 240);
const SIZES = (process.env.SPRITE_MOTION_BENCH_SIZES ?? '32,96,192').split(',').map(Number).filter(n => Number.isInteger(n) && n > 0);

function buildBodies(count, profile) {
  const bodies = [];
  // A fixed floor is included to exercise contact handling in collision profiles.
  bodies.push({ id: 'floor', type: 'static', position: [0, -2, 0], radius: 1.5, collisionEnabled: profile !== 'sparse' });
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / 16), col = i % 16;
    let position, velocity;
    if (profile === 'sparse') {
      position = [col * 4, 2 + row * 3, (row % 3) * 4];
      velocity = [0.15 + (i % 3) * 0.05, 0, 0.05];
    } else if (profile === 'collision-heavy') {
      position = [(col - 7.5) * 1.05, 0.5 + row * 0.9, (row % 4) * 0.7];
      velocity = [((i % 2) ? -1 : 1) * (1 + (i % 4) * 0.25), 0, ((i % 3) - 1) * 0.3];
    } else {
      position = [(col - 7.5) * 1.4, 1 + row * 1.2, (row % 4) * 1.1];
      velocity = [((i % 2) ? -1 : 1) * (6 + (i % 5)), (i % 3) * 0.1, 0];
    }
    bodies.push({ id: `body-${i}`, type: 'dynamic', position, velocity, radius: 0.35 + (i % 4) * 0.05, ccd: profile === 'ccd-heavy', restitution: profile === 'collision-heavy' ? 0.65 : 0.2 });
  }
  return bodies;
}

function percentile(sorted, p) { return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]; }
function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return { medianMs: percentile(sorted, 0.5), p95Ms: percentile(sorted, 0.95), minMs: sorted[0], maxMs: sorted.at(-1) };
}
function runOnce(count, profile) {
  const bodies = buildBodies(count, profile);
  const coordinator = new SpriteSimulationCoordinator3D({
    maxTicks: TICKS,
    sampleEveryTicks: 4,
    simulationId: `e2e-${profile}-${count}`,
    worldConfig: { fixedDt: 1 / 120, gravity: [0, -9.81, 0], velocityIterations: 6, positionIterations: 2, maxSubsteps: 4 }
  });
  const start = performance.now();
  const result = coordinator.run({ bodies });
  const endToEndMs = performance.now() - start;
  const payloadBytes = Buffer.byteLength(JSON.stringify(result.payload));
  const lutBytes = Buffer.byteLength(JSON.stringify(result.motionLUT));
  const player = new MotionLUTPlayer(result.motionLUT);
  const playbackStart = performance.now();
  const playbackSteps = 1000;
  for (let i = 0; i < playbackSteps; i++) player.advance((result.motionLUT.simulation.endTime - result.motionLUT.simulation.startTime) / playbackSteps);
  const playbackMs = performance.now() - playbackStart;
  return {
    endToEndMs, playbackMs, payloadBytes, lutBytes,
    sourceSamples: result.trajectories.reduce((sum, track) => sum + track.samples.length, 0),
    adaptiveSamples: result.motionLUT.tracks.reduce((sum, track) => sum + track.samples.length, 0),
    ticks: result.world.tick, status: result.completion.status,
    watchdogExceeded: !!result.completion.watchdogExceeded
  };
}

const profiles = ['sparse', 'collision-heavy', 'ccd-heavy'];
const rows = [];
for (const size of SIZES) for (const profile of profiles) {
  for (let i = 0; i < WARMUP; i++) runOnce(size, profile);
  const samples = Array.from({ length: REPEATS }, () => runOnce(size, profile));
  rows.push({
    profile, bodies: size, repeats: REPEATS, ticksTarget: TICKS,
    simulationAndLut: summarize(samples.map(s => s.endToEndMs)),
    playback1000Samples: summarize(samples.map(s => s.playbackMs)),
    medianPayloadBytes: percentile(samples.map(s => s.payloadBytes).sort((a,b)=>a-b), 0.5),
    medianLutBytes: percentile(samples.map(s => s.lutBytes).sort((a,b)=>a-b), 0.5),
    medianSourceSamples: percentile(samples.map(s => s.sourceSamples).sort((a,b)=>a-b), 0.5),
    medianAdaptiveSamples: percentile(samples.map(s => s.adaptiveSamples).sort((a,b)=>a-b), 0.5),
    watchdogRuns: samples.filter(s => s.watchdogExceeded).length
  });
}
const output = {
  benchmark: 'sprite-motion-end-to-end',
  runtime: { node: process.version, platform: process.platform, arch: process.arch, cpuCount: process.availableParallelism?.() ?? null },
  config: { repeats: REPEATS, warmup: WARMUP, ticks: TICKS, sizes: SIZES, profiles },
  rows
};
console.log(JSON.stringify(output, null, 2));

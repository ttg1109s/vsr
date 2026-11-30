/** Opt-in performance instrumentation for Sprite simulation and presentation. */
export class SpritePerformanceRecorder {
  constructor({ enabled = false, maxSamples = 500, clock = () => globalThis.performance?.now?.() ?? Date.now(), metadata = {} } = {}) {
    this.enabled = enabled;
    this.maxSamples = Math.max(1, Math.floor(maxSamples));
    this.clock = typeof clock === 'function' ? clock : () => globalThis.performance?.now?.() ?? Date.now();
    this.metadata = { ...metadata };
    this.samples = new Map();
    this.counters = new Map();
    this.startedAt = this.enabled ? this.clock() : null;
    this.finishedAt = null;
  }
  measure(name, fn) {
    if (!this.enabled) return fn();
    const start = this.clock();
    try { return fn(); }
    finally { this.record(name, this.clock() - start); }
  }
  async measureAsync(name, fn) {
    if (!this.enabled) return fn();
    const start = this.clock();
    try { return await fn(); }
    finally { this.record(name, this.clock() - start); }
  }
  record(name, value) {
    if (!this.enabled || !Number.isFinite(value)) return;
    let list = this.samples.get(name);
    if (!list) this.samples.set(name, list = []);
    list.push(value);
    if (list.length > this.maxSamples) list.shift();
  }
  count(name, amount = 1) {
    if (!this.enabled || !Number.isFinite(amount)) return;
    this.counters.set(name, (this.counters.get(name) || 0) + amount);
  }
  addTiming(name, value) { this.record(name, value); }
  increment(name, amount = 1) { this.count(name, amount); }
  setCounter(name, value) { if (this.enabled && Number.isFinite(value)) this.counters.set(name, value); }
  finish(extra = {}) { this.finishedAt = this.clock(); return this.snapshot(extra); }
  snapshot(options = {}) {
    const { reset = false, ...extra } = options;
    const timings = {};
    for (const [name, values] of this.samples) {
      const sorted = [...values].sort((a, b) => a - b);
      const percentile = p => sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] : 0;
      const totalMs = values.reduce((a, b) => a + b, 0);
      const median = sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) : 0;
      timings[name] = { count: values.length, totalMs, mean: values.length ? totalMs / values.length : 0, averageMs: values.length ? totalMs / values.length : 0, median, p95: percentile(.95), p99: percentile(.99), max: sorted.at(-1) || 0, maxMs: sorted.at(-1) || 0 };
    }
    const counters = Object.fromEntries(this.counters);
    if (reset) { this.samples.clear(); this.counters.clear(); }
    return { enabled: this.enabled, metadata: { ...this.metadata }, elapsedMs: this.startedAt == null ? 0 : Math.max(0, (this.finishedAt ?? this.clock()) - this.startedAt), timings, counters, ...extra };
  }
  reset() { this.samples.clear(); this.counters.clear(); }
}
export function createSpritePerformanceRecorder(options = {}) { return new SpritePerformanceRecorder(options); }
export function enableSpritePerformanceInstrumentation(engine, options = {}) {
  engine.spritePerformanceRecorder = new SpritePerformanceRecorder({ enabled: true, ...options });
  return engine.spritePerformanceRecorder;
}
export function disableSpritePerformanceInstrumentation(engine) {
  if (engine.spritePerformanceRecorder) engine.spritePerformanceRecorder.enabled = false;
}
export function getSpritePerformanceSnapshot(engine, options) {
  return engine.spritePerformanceRecorder?.snapshot(options) || { enabled: false, timings: {}, counters: {} };
}

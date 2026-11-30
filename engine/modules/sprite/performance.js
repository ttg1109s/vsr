/**
 * Opt-in performance instrumentation for the Sprite simulation pipeline.
 *
 * The recorder is deliberately dependency-free and does not affect solver
 * decisions. Timing is collected only when enabled; counters are cheap and
 * are scoped to one request/operation.
 */
const now = () => globalThis.performance?.now?.() ?? Date.now();

export class SpritePerformanceRecorder {
  constructor({ enabled = false, clock = now, metadata = {} } = {}) {
    this.enabled = enabled === true;
    this.clock = typeof clock === 'function' ? clock : now;
    this.metadata = { ...metadata };
    this.timings = Object.create(null);
    this.counters = Object.create(null);
    this.startedAt = this.clock();
    this.finishedAt = null;
  }

  increment(name, amount = 1) {
    if (!name || !Number.isFinite(amount)) return;
    this.counters[name] = (this.counters[name] || 0) + amount;
  }

  setCounter(name, value) {
    if (!name || !Number.isFinite(value)) return;
    this.counters[name] = value;
  }

  measure(name, operation) {
    if (typeof operation !== 'function') throw new TypeError('measure requires a function');
    if (!this.enabled) return operation();
    const start = this.clock();
    try {
      const result = operation();
      if (result && typeof result.then === 'function') {
        return result.finally(() => this.addTiming(name, this.clock() - start));
      }
      this.addTiming(name, this.clock() - start);
      return result;
    } catch (error) {
      this.addTiming(name, this.clock() - start);
      throw error;
    }
  }

  async measureAsync(name, operation) {
    if (typeof operation !== 'function') throw new TypeError('measureAsync requires a function');
    if (!this.enabled) return operation();
    const start = this.clock();
    try {
      return await operation();
    } finally {
      this.addTiming(name, this.clock() - start);
    }
  }

  addTiming(name, durationMs) {
    if (!this.enabled || !name || !Number.isFinite(durationMs)) return;
    const entry = this.timings[name] || (this.timings[name] = { count: 0, totalMs: 0, maxMs: 0 });
    entry.count += 1;
    entry.totalMs += Math.max(0, durationMs);
    entry.maxMs = Math.max(entry.maxMs, durationMs);
  }

  finish(extra = {}) {
    this.finishedAt = this.clock();
    return this.snapshot(extra);
  }

  snapshot(extra = {}) {
    const timings = {};
    for (const [name, value] of Object.entries(this.timings)) {
      timings[name] = {
        count: value.count,
        totalMs: value.totalMs,
        averageMs: value.count ? value.totalMs / value.count : 0,
        maxMs: value.maxMs
      };
    }
    return {
      enabled: this.enabled,
      metadata: { ...this.metadata },
      elapsedMs: Math.max(0, (this.finishedAt ?? this.clock()) - this.startedAt),
      timings,
      counters: { ...this.counters },
      ...extra
    };
  }
}

export function createSpritePerformanceRecorder(options) {
  return new SpritePerformanceRecorder(options);
}

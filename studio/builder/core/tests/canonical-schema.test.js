import test from 'node:test';
import assert from 'node:assert/strict';
import { validateScenario } from '../../../../engine/schema/scenario.js';

test('canonical scenario validator imports and compiles under the Builder Node runtime', () => {
  const errors = validateScenario({});
  assert.ok(Array.isArray(errors));
  assert.ok(errors.length > 0);
  assert.ok(errors.some(error => error.includes('formatVersion') || error.includes('required')));
});

test('canonical scenario validator rejects a non-object root', () => {
  assert.deepEqual(validateScenario(null), ['root must be a JSON object']);
  assert.deepEqual(validateScenario([]), ['root must be a JSON object']);
});

test('canonical validator applies draft-07 constraints, not only module loading', () => {
  const errors = validateScenario({ formatVersion: 99 });
  assert.ok(errors.some(error => error.includes('/formatVersion') && error.includes('constant')));
});

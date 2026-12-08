import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createRequirementCheck,
  createRequirementGroup,
  createRequirementReference,
  validateRequirementNode
} from '../index.js';

test('validates a nested AND/NOT requirement tree', () => {
  const req = createRequirementGroup('AND', [
    createRequirementCheck('state', { property: 'has_key', op: '==', value: true }),
    createRequirementGroup('NOT', [
      createRequirementCheck('action_count', {
        target: 'open_door', phase: 'normal', op: '>', value: 0
      })
    ])
  ]);
  assert.equal(validateRequirementNode(req).valid, true);
});

test('rejects a standalone check as the root requirement', () => {
  const result = validateRequirementNode(
    createRequirementCheck('state', { property: 'ready', value: true })
  );
  assert.equal(result.valid, false);
  assert.ok(result.diagnostics.some(item => item.code === 'REQ_ROOT_MUST_BE_EXPRESSION'));
});

test('enforces NOT and null expression arity', () => {
  for (const logic of ['NOT', null]) {
    const result = validateRequirementNode(createRequirementGroup(logic, [
      createRequirementCheck('state', { property: 'a', value: true }),
      createRequirementCheck('state', { property: 'b', value: true })
    ]));
    assert.ok(result.diagnostics.some(item => item.code === 'REQ_ARITY'));
  }
});

test('requires stats.field because LogicSystem.checkSingle reads it', () => {
  const result = validateRequirementNode(createRequirementGroup('AND', [{
    type: 'stats', subtype: 'characters', target: 'player', property: 'health',
    op: '>', value: 0
  }]));
  assert.ok(result.diagnostics.some(item =>
    item.code === 'REQ_FIELD_REQUIRED' && item.path.endsWith('.field')
  ));
});

test('rejects set.sprite because it is neither schema-authorable nor runtime-retrievable', () => {
  const result = validateRequirementNode(createRequirementGroup('AND', [
    createRequirementCheck('set', {
      subtype: 'sprite', target: 'hero', property: 'visible', op: '==', value: true
    })
  ]));
  assert.equal(result.valid, false);
  assert.ok(result.diagnostics.some(item => item.code === 'REQ_SUBTYPE_UNSUPPORTED'));
});

test('detects missing and cyclic requirement templates', () => {
  const missing = validateRequirementNode(createRequirementReference('missing'));
  assert.ok(missing.diagnostics.some(item => item.code === 'REQ_TEMPLATE_NOT_FOUND'));

  const templates = {
    a: createRequirementReference('b'),
    b: createRequirementReference('a')
  };
  const cyclic = validateRequirementNode(createRequirementReference('a'), { templates });
  assert.ok(cyclic.diagnostics.some(item => item.code === 'REQ_TEMPLATE_CYCLE'));
});


test('restricts item.hand to runtime-meaningful operations', () => {
  const validHas = validateRequirementNode(createRequirementGroup('AND', [
    createRequirementCheck('item', { subtype: 'hand', op: 'has', value: 'sword' })
  ]));
  assert.equal(validHas.valid, true);

  const invalidNumeric = validateRequirementNode(createRequirementGroup('AND', [
    createRequirementCheck('item', { subtype: 'hand', op: '>', value: 'sword' })
  ]));
  assert.ok(invalidNumeric.diagnostics.some(item => item.code === 'REQ_ITEM_OPERATOR'));
});


test('accepts sprite position fields r and s after schema alignment', () => {
  for (const field of ['r', 's']) {
    const result = validateRequirementNode(createRequirementGroup('AND', [
      createRequirementCheck('sprite', {
        subtype: 'sprite', target: 'hero', property: 'position', field, op: '==', value: 1
      })
    ]));
    assert.equal(result.valid, true, JSON.stringify(result.diagnostics));
  }
});


test('restricts numeric and property-specific requirement operators', () => {
  const statsHas = validateRequirementNode(createRequirementGroup('AND', [
    createRequirementCheck('stats', { subtype: 'characters', target: 'player', property: 'hp', field: 'current', op: 'has', value: 1 })
  ]));
  assert.ok(statsHas.diagnostics.some(item => item.code === 'REQ_STATS_OPERATOR'));

  const spritePositionHas = validateRequirementNode(createRequirementGroup('AND', [
    createRequirementCheck('sprite', { subtype: 'sprite', target: 'hero', property: 'position', field: 'x', op: 'has', value: 1 })
  ]));
  assert.ok(spritePositionHas.diagnostics.some(item => item.code === 'REQ_SPRITE_NUMERIC_OPERATOR'));

  const impactGreater = validateRequirementNode(createRequirementGroup('AND', [
    createRequirementCheck('impact', { target: 'hero', property: 'physics', op: '>', value: true })
  ]));
  assert.ok(impactGreater.diagnostics.some(item => item.code === 'REQ_IMPACT_OPERATOR'));
});

test('rejects membership operators for sprite position', () => {
  const result = validateRequirementNode(createRequirementGroup('AND', [
    createRequirementCheck('sprite', { subtype: 'sprite', target: 'hero', property: 'position', field: 'x', op: 'has', value: 1 })
  ]));
  assert.ok(result.diagnostics.some(item => item.code === 'REQ_SPRITE_NUMERIC_OPERATOR'));
});

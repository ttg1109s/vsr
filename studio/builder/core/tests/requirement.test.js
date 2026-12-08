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
  const result = validateRequirementNode(createRequirementGroup('AND', [
    createRequirementCheck('stats', {
      subtype: 'characters', target: 'player', property: 'health',
      op: '>', value: 0
    })
  ]));
  assert.ok(result.diagnostics.some(item =>
    item.code === 'REQ_FIELD_REQUIRED' && item.path.endsWith('.field')
  ));
});

test('reports set.sprite as a runtime capability gap without silently accepting it as implemented', () => {
  const result = validateRequirementNode(createRequirementGroup('AND', [
    createRequirementCheck('set', {
      subtype: 'sprite', target: 'hero', property: 'visible', op: '==', value: true
    })
  ]));
  assert.equal(result.valid, true);
  assert.ok(result.diagnostics.some(item => item.code === 'REQ_SET_SPRITE_NO_RETRIEVER'));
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

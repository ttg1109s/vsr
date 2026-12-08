import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEffectPayload,
  validateRunnableList,
  validateRequirementNode
} from '../index.js';

const validate = list => validateRunnableList(list, {
  validateRequirement: validateRequirementNode
});

test('accepts set/state bool without operation', () => {
  const result = validate([{
    type: 'set', subtype: 'state', target: 'has_key',
    dataType: 'bool', value: true
  }]);
  assert.equal(result.valid, true);
});

test('requires set/state operation for int and forbids it for bool/str', () => {
  const missing = validate([{
    type: 'set', subtype: 'state', target: 'score',
    dataType: 'int', value: 2
  }]);
  assert.ok(missing.diagnostics.some(item => item.code === 'EFF_SET_STATE_OPERATION'));

  const forbidden = validate([{
    type: 'set', subtype: 'state', target: 'flag',
    dataType: 'bool', operation: 'replace', value: true
  }]);
  assert.ok(forbidden.diagnostics.some(item => item.code === 'EFF_SET_STATE_OPERATION_FORBIDDEN'));
});

test('checks type/subtype-specific CMS value shapes', () => {
  const valid = validate([{
    type: 'cms', table: 'characters', id: 'player',
    column: 'relationship', method: 'add', value: ['friend', 'npc_01']
  }]);
  assert.equal(valid.valid, true);

  const invalid = validate([{
    type: 'cms', table: 'characters', id: 'player',
    column: 'relationship', method: 'add', value: 'friend'
  }]);
  assert.ok(invalid.diagnostics.some(item => item.code === 'EFF_CMS_VALUE'));
});

test('accepts notify default subtype and inline skip_all control payload', () => {
  assert.equal(validate([{ type: 'notify', text: 'hello' }]).valid, true);
  assert.equal(validate([{
    type: 'effect',
    inline: [{ type: 'notify', text: 'hello' }, { type: 'skip_all' }]
  }]).valid, true);
});

test('distinguishes runnable wrapper fields from inline payload fields', () => {
  const wrapperGate = validate([{
    type: 'set', subtype: 'state', target: 'flag',
    dataType: 'bool', value: true,
    req: { logic: 'AND', check: [{ type: 'state', property: 'ready', op: '==', value: true }] }
  }]);
  assert.equal(wrapperGate.valid, true);

  const inlineGate = validate([{
    type: 'effect',
    inline: { type: 'set', subtype: 'state', target: 'flag', dataType: 'bool', value: true, req: {} }
  }]);
  assert.ok(inlineGate.diagnostics.some(item => item.code === 'EFF_UNKNOWN_FIELD'));
});

test('detects recursive effect templates', () => {
  const result = validate([{ type: 'effect', ref: 'loop' }]);
  // No template is supplied, so the first diagnostic is a missing reference.
  assert.ok(result.diagnostics.some(item => item.code === 'EFF_TEMPLATE_NOT_FOUND'));

  const cyclic = validateRunnableList([{ type: 'effect', ref: 'loop' }], {
    templates: { loop: [{ type: 'effect', ref: 'loop' }] },
    validateRequirement: validateRequirementNode
  });
  assert.ok(cyclic.diagnostics.some(item => item.code === 'EFF_TEMPLATE_CYCLE'));
});

test('creates branch-aware payload defaults', () => {
  const boolState = createEffectPayload('set', 'state', { dataType: 'bool', value: true });
  assert.equal(Object.hasOwn(boolState, 'operation'), false);

  const emptyCms = createEffectPayload('cms', 'characters', { method: 'empty' });
  assert.equal(Object.hasOwn(emptyCms, 'value'), false);

  const moveList = createEffectPayload('characters', 'moving', { exec: 'set', property: 'moveList' });
  assert.deepEqual(moveList.value, []);
});


test('accepts schema-common hide field and warns when handler ignores it', () => {
  const result = validate([{ type: 'goto', subtype: 'scene', target: 'intro', hide: true }]);
  assert.equal(result.valid, true);
  assert.ok(result.diagnostics.some(item => item.code === 'EFF_HIDE_UNUSED' && item.severity === 'warning'));
  assert.equal(result.diagnostics.some(item => item.code === 'EFF_UNKNOWN_FIELD'), false);

  const itemHide = validate([{ type: 'item', subtype: 'stats', target: 'sword', property: 'damage', value: 1, hide: true }]);
  assert.equal(itemHide.valid, true);
  assert.equal(itemHide.diagnostics.some(item => item.code === 'EFF_HIDE_UNUSED'), false);

  const invalidType = validate([{ type: 'skip_all', hide: 'yes' }]);
  assert.ok(invalidType.diagnostics.some(item => item.code === 'EFF_HIDE_TYPE'));
});


test('accepts hide on inline item payloads and warns on unsupported inline handlers', () => {
  const itemInline = validate([{
    type: 'effect',
    inline: { type: 'item', subtype: 'add', target: 'potion', hide: true }
  }]);
  assert.equal(itemInline.valid, true);
  assert.equal(itemInline.diagnostics.some(item => item.code === 'EFF_HIDE_UNUSED'), false);

  const nonItemInline = validate([{
    type: 'effect',
    inline: { type: 'notify', text: 'hello', hide: true }
  }]);
  assert.equal(nonItemInline.valid, true);
  assert.ok(nonItemInline.diagnostics.some(item => item.code === 'EFF_HIDE_UNUSED' && item.severity === 'warning'));
});





test('accepts set.sprite transform now declared by the schema', () => {
  const result = validate([{
    type: 'set', subtype: 'sprite', target: 'hero',
    property: 'transform', value: { scale: 1.25, rotate: 30 }
  }]);
  assert.equal(result.valid, true, JSON.stringify(result.diagnostics));
});

test('supports characters.edit_stats field=unknown in wrapper and inline payloads', () => {
  const wrapper = validate([{
    type: 'characters', subtype: 'edit_stats', target: 'npc',
    property: 'secret', field: 'unknown', mode: 'enable'
  }]);
  assert.equal(wrapper.valid, true, JSON.stringify(wrapper.diagnostics));

  const inline = validate([{
    type: 'effect',
    inline: {
      type: 'characters', subtype: 'edit_stats', target: 'npc',
      property: 'secret', field: 'unknown', mode: 'disable'
    }
  }]);
  assert.equal(inline.valid, true, JSON.stringify(inline.diagnostics));
});

test('rejects manage_effect chat hooks with empty block or choice IDs', () => {
  for (const hook of [':choice', 'block:']) {
    const result = validate([{
      type: 'manage_effect',
      inline: { space: 'chat', in: hook, subtype: 'locked', target: 'chat', index: [0] }
    }]);
    assert.ok(result.diagnostics.some(item => item.code === 'EFF_MANAGE_CHAT_HOOK'));
  }
});


test('validates common hide field on inline control payloads', () => {
  const manage = validate([{
    type: 'effect',
    inline: { type: 'manage_effect', hide: true, inline: { space: 'router', in: 'enter', subtype: 'locked', target: 'r', index: [0] } }
  }]);
  assert.equal(manage.valid, true);
  assert.ok(manage.diagnostics.some(item => item.code === 'EFF_HIDE_UNUSED' && item.path.endsWith('.hide')));

  const skipAllInvalid = validate([{
    type: 'effect', inline: { type: 'skip_all', hide: 'yes' }
  }]);
  assert.ok(skipAllInvalid.diagnostics.some(item => item.code === 'EFF_HIDE_TYPE'));
});


test('validates nested falling environment and world schema constraints', () => {
  const invalid = validate([{
    type: 'set', subtype: 'sprite', target: 'hero', property: 'position',
    value: [[0, 0, 0], []],
    falling: {
      environment: [{ shape: 'sphere', radius: -1, offset: 'bad', enabled: 'yes' }],
      world: { gravity: [0, 1], velocityIterations: 0, positionIterations: -1, planeOffset: 'bad' }
    }
  }]);
  for (const code of ['EFF_FALLING_RADIUS', 'EFF_FALLING_OFFSET', 'EFF_FALLING_ENABLED', 'EFF_FALLING_VEC3', 'EFF_FALLING_WORLD_ITERATIONS', 'EFF_FALLING_WORLD_OFFSET']) {
    assert.ok(invalid.diagnostics.some(item => item.code === code), code);
  }

  const valid = validate([{
    type: 'set', subtype: 'sprite', target: 'hero', property: 'position',
    value: [[0, 0, 0], []],
    falling: {
      environment: [{ shape: 'plane', normal: [0, 1, 0], offset: 0, enabled: true }],
      world: { gravity: [0, -9.81, 0], dimension: '3D', plane: 'XZ', velocityIterations: 8, positionIterations: 3 }
    }
  }]);
  assert.equal(valid.valid, true, JSON.stringify(valid.diagnostics));
});


test('keeps vfx resume valid for wrappers but invalid for inline effect_details', () => {
  const wrapper = validate([{ type: 'vfx', subtype: 'media', control: 'resume' }]);
  assert.equal(wrapper.valid, true, JSON.stringify(wrapper.diagnostics));

  const inline = validate([{
    type: 'effect', inline: { type: 'vfx', subtype: 'media', control: 'resume' }
  }]);
  assert.ok(inline.diagnostics.some(item => item.code === 'EFF_VFX_INLINE_CONTROL'));
});


test('validates CMS met count using the runtime parser semantics', () => {
  const invalid = validate([{
    type: 'cms', table: 'characters', id: 'player',
    column: 'met', method: 'set', value: { id: 'npc', count: true }
  }]);
  assert.ok(invalid.diagnostics.some(item => item.code === 'EFF_CMS_VALUE'));

  const valid = validate([{
    type: 'cms', table: 'characters', id: 'player',
    column: 'met', method: 'set', value: { id: 'npc', count: '2' }
  }]);
  assert.equal(valid.valid, true, JSON.stringify(valid.diagnostics));
});


test('covers manage_effect subtype and space-specific conditional branches', () => {
  const cases = [
    [{ space: 'router', in: 'enter', subtype: 'locked', target: 'r' }, 'EFF_FIELD_REQUIRED'],
    [{ space: 'router', in: 'enter', subtype: 'locked', target: 'r', index: 0 }, 'EFF_MANAGE_INDEX_ARRAY'],
    [{ space: 'router', in: 'bad-hook', subtype: 'locked', target: 'r', index: [0] }, 'EFF_MANAGE_HOOK'],
    [{ space: 'item', in: 'bad-hook', subtype: 'locked', target: 'potion', index: [0] }, 'EFF_MANAGE_HOOK'],
    [{ space: 'character_move', in: 'bad-hook', subtype: 'locked', target: 'npc', moveEntryId: 'bad id', index: [0] }, 'EFF_MANAGE_HOOK'],
    [{ space: 'character_move', in: 'enter', subtype: 'locked', target: 'npc', moveEntryId: 'bad id', index: [0] }, 'EFF_MOVE_ENTRY_ID'],
    [{ space: 'router', in: 'enter', subtype: 'add_effect', target: 'r' }, 'EFF_MANAGE_CONTENT'],
    [{ space: 'router', in: 'enter', subtype: 'locked', target: 'r', index: [0], content: { type: 'notify', text: 'unused' } }, 'EFF_MANAGE_CONTENT_UNUSED']
  ];

  for (const [inline, expectedCode] of cases) {
    const result = validate([{ type: 'manage_effect', inline }]);
    assert.ok(
      result.diagnostics.some(item => item.code === expectedCode),
      expectedCode + ': ' + JSON.stringify(inline) + ' -> ' + JSON.stringify(result.diagnostics)
    );
  }

  const addEffect = validate([{
    type: 'manage_effect',
    inline: {
      space: 'router', in: 'enter', subtype: 'add_effect', target: 'r',
      content: { type: 'notify', text: 'added' }
    }
  }]);
  assert.equal(addEffect.valid, true, JSON.stringify(addEffect.diagnostics));

  const moveHook = validate([{
    type: 'manage_effect',
    inline: {
      space: 'character_move', in: 'enter', subtype: 'locked',
      target: 'npc', moveEntryId: 'move-1', index: [0]
    }
  }]);
  assert.equal(moveHook.valid, true, JSON.stringify(moveHook.diagnostics));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { EFFECT_RUNNABLE_TYPES, EFFECT_PAYLOAD_TYPES, REQUIREMENT_CAPABILITIES } from '../registry.js';

const schemaUrl = new URL('../../../../engine/schema/scenario.schema.json', import.meta.url);
const schema = JSON.parse(await readFile(schemaUrl, 'utf8'));

const findIf = (items, props) => items.find(item =>
  Object.entries(props).every(([key, value]) => item?.if?.properties?.[key]?.const === value)
);

test('requirement sprite position schema permits runtime fields r and s', () => {
  assert.deepEqual(
    schema.definitions.requirement_check.properties.field.enum,
    ['current', 'max', 'x', 'y', 'z', 'r', 's']
  );
});

test('requirement item.hand membership branch matches runtime operators', () => {
  const item = findIf(schema.definitions.requirement_check.allOf, { type: 'item' });
  const hand = item.then.allOf.find(rule =>
    rule.if?.properties?.subtype?.const === 'hand' &&
    rule.if?.properties?.op?.enum?.includes('has')
  );
  assert.ok(hand);
  assert.deepEqual(hand.then.properties.op.enum, ['has', '!has']);
  assert.deepEqual(hand.then.properties.value, { type: 'string' });
  assert.deepEqual(hand.then.required, []);
});

test('set.sprite transform is schema-authorable in wrapper and inline forms', () => {
  for (const definition of [schema.definitions.runnable_wrapper, schema.definitions.effect_details]) {
    let found = false;
    const walk = node => {
      if (!node || typeof node !== 'object') return;
      const values = node.properties?.property?.enum;
      if (Array.isArray(values) && values.includes('state') && values.includes('rotate')) {
        if (values.includes('transform')) found = true;
      }
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) value.forEach(walk);
        else if (value && typeof value === 'object') walk(value);
      }
    };
    walk(definition);
    assert.equal(found, true);
  }
});

test('inline characters.edit_stats supports field=unknown like wrapper form', () => {
  const wrapperChars = findIf(schema.definitions.runnable_wrapper.allOf, { type: 'characters' });
  const inlineChars = findIf(schema.definitions.effect_details.allOf, { type: 'characters' });
  const wrapperEdit = findIf(wrapperChars.then.allOf, { subtype: 'edit_stats' });
  const inlineEdit = findIf(inlineChars.then.allOf, { subtype: 'edit_stats' });
  assert.deepEqual(inlineEdit.then, wrapperEdit.then);
});

test('requirement set subtype does not advertise unavailable set.sprite', () => {
  const set = findIf(schema.definitions.requirement_check.allOf, { type: 'set' });
  assert.equal(set.then.properties.subtype.enum.includes('sprite'), false);
});


test('vfx control enum differs between wrapper and inline schema contexts', () => {
  assert.deepEqual(
    schema.definitions.runnable_wrapper.properties.control.enum,
    ['start', 'stop', 'repeat', 'play', 'pause', 'resume']
  );
  const inlineRule = schema.definitions.effect_details.allOf.find(rule =>
    rule.if?.properties?.type?.const === 'vfx' &&
    rule.then?.properties?.control?.enum
  );
  assert.ok(inlineRule);
  assert.deepEqual(inlineRule.then.properties.control.enum, ['start', 'stop', 'repeat', 'play', 'pause']);
});


test('Builder capability type registries match canonical schema type enums', () => {
  assert.deepEqual(
    schema.definitions.runnable_wrapper.properties.type.enum,
    [...EFFECT_RUNNABLE_TYPES]
  );
  assert.deepEqual(
    [...schema.definitions.effect_details.properties.type.enum].sort(),
    [...EFFECT_PAYLOAD_TYPES, 'skip_all'].sort()
  );
  assert.deepEqual(
    [...schema.definitions.requirement_check.properties.type.enum].sort(),
    Object.keys(REQUIREMENT_CAPABILITIES).sort()
  );
});


test('set.sprite outer value contract permits nested position tuples in both contexts', () => {
  for (const definition of [schema.definitions.runnable_wrapper, schema.definitions.effect_details]) {
    const setRule = findIf(definition.allOf, { type: 'set' });
    const spriteRule = findIf(setRule.then.allOf, { subtype: 'sprite' });
    assert.deepEqual(
      spriteRule.then.properties.value.type,
      ['string', 'number', 'array', 'object']
    );
    const positionRule = findIf(spriteRule.then.allOf, { property: 'position' });
    assert.ok(positionRule.then.properties.value.oneOf.some(branch =>
      branch.type === 'array' &&
      branch.items?.[0]?.type === 'array' &&
      branch.items?.[1]?.type === 'array'
    ));
  }
});

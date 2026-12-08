import test from 'node:test';
import assert from 'node:assert/strict';
import { validateScenario, normalizeScenario } from '../../../../engine/schema/scenario.js';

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


const minimalScenario = () => ({
  formatVersion: 1,
  meta: {
    title: 'Schema smoke fixture',
    desc: 'Minimal canonical scenario used by Builder tests.',
    version: '1.0.0',
    language: 'vi',
    writer: null,
    ageRating: '16+',
    tags: [],
    entryScene: 'start'
  },
  globalStates: {},
  templates: {},
  itemInfo: {},
  passwords: {},
  scenes: {
    start: {
      meta: { title: 'Start' },
      set: { activeRouterId: 'main' },
      routers: {
        main: {
          meta: { subTitleStatus: 'Entry' },
          set: { blocked: false, visited: false, countVisited: 0 },
          actions: []
        }
      }
    }
  },
  actions: {},
  chat: {},
  characters: {},
  endings: {},
  config: {}
});

test('canonical validator accepts a minimal structurally valid scenario', () => {
  assert.deepEqual(validateScenario(minimalScenario()), []);
});

test('canonical normalizer applies schema defaults and returns a valid scenario', () => {
  const normalized = normalizeScenario(minimalScenario());
  assert.equal(normalized.meta.entryCharacter, 'player');
  assert.equal(normalized.config.fakerMode, 'soul');
  assert.deepEqual(validateScenario(normalized), []);
});


test('canonical schema enforces manage_effect conditional branches', () => {
  const withEffect = inline => {
    const scenario = minimalScenario();
    scenario.scenes.start.routers.main.loop = {
      enter: [{ type: 'manage_effect', inline }]
    };
    return scenario;
  };

  const valid = validateScenario(withEffect({
    space: 'router', in: 'enter', subtype: 'locked', target: 'main', index: [0]
  }));
  assert.deepEqual(valid, []);

  const invalidCases = [
    [{ space: 'router', in: 'not-a-hook', subtype: 'locked', target: 'main', index: [0] }, '/inline/in'],
    [{ space: 'chat', in: 'block-without-choice', subtype: 'locked', target: 'chat_1', index: [0] }, '/inline/in'],
    [{ space: 'character_move', in: 'enter', subtype: 'locked', target: 'npc', index: [0] }, '/inline/moveEntryId'],
    [{ space: 'router', in: 'enter', subtype: 'locked', target: 'main' }, '/inline/index'],
    [{ space: 'router', in: 'enter', subtype: 'add_effect', target: 'main' }, '/inline/content']
  ];

  for (const [inline, expectedPath] of invalidCases) {
    const errors = validateScenario(withEffect(inline));
    assert.ok(
      errors.some(error => error.includes(expectedPath)),
      expectedPath + ': ' + JSON.stringify(errors)
    );
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { manageEffect } from '../../../../engine/modules/Management.js';

function createEngine(src) {
  const overrides = new Map();
  const state = {
    sceneId: 'scene1',
    getRuntime(path, params = {}) {
      if (path === 'effect_overrides.[key]') return overrides.get(params.key);
      return undefined;
    },
    set(path, value, params = {}) {
      if (path === 'effect_overrides.[key]') overrides.set(params.key, structuredClone(value));
    },
    get() { return undefined; }
  };
  return { src, api: { engine: { state } }, overrides };
}

const routerSource = list => ({
  path: { routers: { main: 'scene1' } },
  scenes: { scene1: { routers: { main: { loop: { enter: list } } } } }
});

test('runtime manage_effect locks and unlocks selected router entries', async () => {
  const engine = createEngine(routerSource([
    { type: 'notify', text: 'one' },
    { type: 'notify', text: 'two' }
  ]));

  await manageEffect(engine, {
    space: 'router', in: 'enter', subtype: 'locked', target: 'main', index: [0]
  });
  const key = 'scene1_main_enter';
  assert.equal(engine.overrides.get(key)[0].skip, true);

  await manageEffect(engine, {
    space: 'router', in: 'enter', subtype: 'unlocked', target: 'main', index: [0]
  });
  assert.equal(engine.overrides.get(key)[0].skip, false);
});

test('runtime manage_effect inserts and removes effects using stable original indexes', async () => {
  const engine = createEngine(routerSource([
    { type: 'notify', text: 'one' },
    { type: 'notify', text: 'two' },
    { type: 'notify', text: 'three' }
  ]));

  await manageEffect(engine, {
    space: 'router', in: 'enter', subtype: 'add_effect', target: 'main',
    index: [0, 2], content: { type: 'notify', text: 'inserted' }
  });
  const key = 'scene1_main_enter';
  assert.deepEqual(engine.overrides.get(key).map(item => item.text), [
    'inserted', 'one', 'two', 'inserted', 'three'
  ]);

  await manageEffect(engine, {
    space: 'router', in: 'enter', subtype: 'remove_effect', target: 'main', index: [0, 3]
  });
  assert.deepEqual(engine.overrides.get(key).map(item => item.text), [
    'one', 'two', 'three'
  ]);
});

test('runtime manage_effect resolves chat hooks by block ID and stable choice ID', async () => {
  const engine = createEngine({
    chat: {
      chat1: {
        block: { block1: { choice_id: 'group1' } },
        choice: { group1: [
          { id: 'choice1', effect: [{ type: 'notify', text: 'first' }] },
          { id: 'choice:variant', effect: [{ type: 'notify', text: 'second' }] }
        ] }
      }
    }
  });

  await manageEffect(engine, {
    space: 'chat', in: 'block1:choice:variant', subtype: 'locked',
    target: 'chat1', index: [0]
  });
  assert.equal(
    engine.overrides.get('chat_chat1_block1_choice:variant')[0].skip,
    true
  );
});

test('runtime manage_effect resolves character_move hooks by stable moveEntryId', async () => {
  const engine = createEngine({
    characters: {
      hero: {
        moveList: [{
          entryId: 'walk-1',
          loop: { enter: [{ type: 'notify', text: 'arrived' }] }
        }]
      }
    }
  });

  await manageEffect(engine, {
    space: 'character_move', in: 'enter', subtype: 'locked',
    target: 'hero', moveEntryId: 'walk-1', index: [0]
  });
  assert.equal(
    engine.overrides.get('char_move_hero_entry_walk-1_enter')[0].skip,
    true
  );
});

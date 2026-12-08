import test from 'node:test';
import assert from 'node:assert/strict';
import { LogicSystem } from '../../../../engine/modules/Logic.js';

function runtime({ src = {}, inventory = [], hand = [], runtimeObjects = {}, values = {}, impacts = new Map() } = {}) {
  const state = {
    get(path, params = {}) {
      if (path === 'globalState.value') return values[params.id];
      if (path === 'item.current') return values[`item:${params.id}:current`];
      if (path === 'itemInfo.[id].stats.[statId].current') return runtimeObjects.itemStats?.[params.id]?.[params.statId]?.current;
      if (path === 'itemInfo.[id].stats.[statId].max') return runtimeObjects.itemStats?.[params.id]?.[params.statId]?.max;
      if (path === 'char.current') return values[`char:${params.charId}:${params.statId}`];
      if (path === 'char.max') return values[`charMax:${params.charId}:${params.statId}`];
      return undefined;
    },
    getRuntime(path, params = {}) {
      if (path === 'actions.[id]') return runtimeObjects.actions?.[params.id];
      if (path === 'scenes.[id]') return runtimeObjects.scenes?.[params.id];
      return undefined;
    },
    getRuntimeSnapshot(path, params = {}) {
      if (path === 'sprites.[id]') return runtimeObjects.sprites?.[params.id];
      if (path === 'itemInfo.[id].stats.[statId].current') return runtimeObjects.itemStats?.[params.id]?.[params.statId]?.current;
      if (path === 'itemInfo.[id].stats.[statId].max') return runtimeObjects.itemStats?.[params.id]?.[params.statId]?.max;
      return undefined;
    }
  };
  return {
    src,
    api: { engine: { state } },
    getInventory: () => inventory,
    getHand: () => hand,
    redirectTarget: id => id,
    lastSpriteImpact: impacts
  };
}

const check = (engine, condition) => LogicSystem.checkSingle.call(engine, condition);

test('runtime Requirement item.hand supports membership and ordered-list equality', () => {
  const engine = runtime({
    src: { itemInfo: { key: {}, coin: {} } },
    hand: ['key', 'coin']
  });
  assert.equal(check(engine, { type: 'item', subtype: 'hand', op: 'has', value: 'key' }).pass, true);
  assert.equal(check(engine, { type: 'item', subtype: 'hand', op: '==', value: ['key', 'coin'] }).pass, true);
  assert.equal(check(engine, { type: 'item', subtype: 'hand', op: '==', value: ['coin', 'key'] }).pass, false);
});

test('runtime Requirement sprite position reads x/y/z and transform r/s fields', () => {
  const engine = runtime({
    src: { sprite: { hero: {} } },
    runtimeObjects: {
      sprites: {
        hero: {
          position: { location: [10, 20, 30] },
          transform: { rotate: 45, scale: 1.5 },
          layer: 3,
          state: 'idle'
        }
      }
    }
  });

  for (const [field, value] of [['x', 10], ['y', 20], ['z', 30], ['r', 45], ['s', 1.5]]) {
    assert.equal(check(engine, {
      type: 'sprite', subtype: 'sprite', target: 'hero',
      property: 'position', field, op: '==', value
    }).pass, true, field);
  }
});

test('runtime Requirement impact checks preserve string and boolean value types', () => {
  const impacts = new Map([['hero', { targetSpriteId: 'wall', physics: true }]]);
  const engine = runtime({
    src: { sprite: { hero: {}, wall: {} } },
    impacts
  });
  assert.equal(check(engine, {
    type: 'impact', target: 'hero', property: 'target', op: '==', value: 'wall'
  }).pass, true);
  assert.equal(check(engine, {
    type: 'impact', target: 'hero', property: 'physics', op: '==', value: true
  }).pass, true);
  assert.equal(check(engine, {
    type: 'impact', target: 'hero', property: 'physics', op: '==', value: 'true'
  }).pass, false);
});

test('runtime Requirement action_count reads a non-negative safe integer phase counter', () => {
  const engine = runtime({
    src: { actions: { open: {} } },
    runtimeObjects: { actions: { open: { count: { normal: 2, pass: 1 } } } }
  });
  assert.equal(check(engine, {
    type: 'action_count', target: 'open', phase: 'normal', op: '>=', value: 2
  }).pass, true);
  assert.equal(check(engine, {
    type: 'action_count', target: 'open', phase: 'normal', op: '==', value: 2.5
  }).pass, false);
});

test('runtime Requirement state compares the native global-state value', () => {
  const engine = runtime({
    src: { globalStates: { unlocked: { type: 'boolean', value: true } } },
    values: { unlocked: true }
  });
  assert.equal(check(engine, {
    type: 'state', property: 'unlocked', op: '==', value: true
  }).pass, true);
});


test('runtime Requirement stats reads character and item current/max fields', () => {
  const engine = runtime({
    src: {
      characters: { hero: { stats: { strength: {} } } },
      itemInfo: { sword: { stats: { damage: {} } } }
    },
    values: { 'char:hero:strength': 8 },
    runtimeObjects: { itemStats: { sword: { damage: { current: 12, max: 20 } } } }
  });
  assert.equal(check(engine, {
    type: 'stats', subtype: 'characters', target: 'hero',
    property: 'strength', field: 'current', op: '>=', value: 8
  }).pass, true);
  assert.equal(check(engine, {
    type: 'stats', subtype: 'item', target: 'sword',
    property: 'damage', field: 'max', op: '==', value: 20
  }).pass, true);
});

test('runtime Requirement sprite state and layer use property-specific shapes', () => {
  const engine = runtime({
    src: { sprite: { hero: {} } },
    runtimeObjects: {
      sprites: { hero: { state: 'idle', layer: 4 } }
    }
  });
  assert.equal(check(engine, {
    type: 'sprite', subtype: 'sprite', target: 'hero',
    property: 'state', op: '==', value: 'idle'
  }).pass, true);
  assert.equal(check(engine, {
    type: 'sprite', subtype: 'sprite', target: 'hero',
    property: 'layer', op: '>=', value: 3
  }).pass, true);
});

test('runtime Requirement item inventory and usage read canonical inventory and usage values', () => {
  const engine = runtime({
    src: { itemInfo: { key: {}, potion: {} } },
    inventory: ['key', 'potion'],
    values: { 'item:potion:current': 2 }
  });
  assert.equal(check(engine, {
    type: 'item', subtype: 'inventory', op: 'has', value: 'key'
  }).pass, true);
  assert.equal(check(engine, {
    type: 'item', subtype: 'usage', target: 'potion', op: '==', value: 2
  }).pass, true);
});

test('runtime Requirement set reads the selected target object set property', () => {
  const engine = runtime({
    src: { scenes: { start: {} } },
    runtimeObjects: { scenes: { start: { set: { visited: true } } } }
  });
  assert.equal(check(engine, {
    type: 'set', subtype: 'scene', target: 'start',
    property: 'visited', op: '==', value: true
  }).pass, true);
});

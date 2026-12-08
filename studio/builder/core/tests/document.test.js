import test from 'node:test';
import assert from 'node:assert/strict';
import { createStudioDocument } from '../index.js';

test('document owns a copy and supports array/bracket JSON paths', () => {
  const scenario = {
    actions: {
      'open.door': {
        effect: [{ type: 'set', subtype: 'state', target: 'door_open', dataType: 'bool', value: true }]
      }
    },
    globalStates: { door_open: false },
    scenes: {}
  };
  const doc = createStudioDocument(scenario);
  scenario.actions['open.door'].effect[0].value = false;

  assert.equal(doc.get('actions["open.door"].effect[0].target'), 'door_open');
  assert.equal(doc.get('actions["open.door"].effect[0].value'), true);
});

test('validateAll checks effect structure and static references', () => {
  const doc = createStudioDocument({
    actions: {
      open: {
        effect: [{ type: 'set', subtype: 'state', target: 'door_open', dataType: 'bool', value: true }]
      }
    },
    globalStates: { door_open: false },
    scenes: {
      entry: { routers: { main: { actions: ['open'], sprites: [] } } }
    },
    sprite: {},
    characters: {},
    itemInfo: {},
    templates: { requirements: {}, effects: {} }
  });
  assert.equal(doc.validateAll().valid, true);
  assert.equal(doc.validateReferences().valid, true);
});

test('validateAll reports missing action and global state references', () => {
  const doc = createStudioDocument({
    actions: {
      open: {
        effect: [{ type: 'set', subtype: 'state', target: 'missing_state', dataType: 'bool', value: true }]
      }
    },
    globalStates: {},
    scenes: {
      entry: { routers: { main: { actions: ['missing_action'], sprites: [] } } }
    },
    sprite: {},
    characters: {},
    itemInfo: {},
    templates: { requirements: {}, effects: {} }
  });
  const codes = doc.validateAll().diagnostics.map(item => item.code);
  assert.ok(codes.includes('REF_EFFECT_TARGET_MISSING'));
  assert.ok(codes.includes('REF_ACTION_MISSING'));
});

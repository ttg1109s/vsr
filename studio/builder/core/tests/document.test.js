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


test('validateReferences checks manage_effect chat choices and character move entries', () => {
  const doc = createStudioDocument({
    actions: {
      open: {
        effect: [
          { type: 'manage_effect', inline: { space: 'chat', in: 'block1:missing', subtype: 'locked', target: 'chat1', index: [0] } },
          { type: 'manage_effect', inline: { space: 'character_move', in: 'enter', subtype: 'locked', target: 'hero', moveEntryId: 'missing', index: [0] } }
        ]
      }
    },
    chat: {
      chat1: {
        block: { block1: { choice_id: 'group1' } },
        choice: { group1: [{ id: 'choice1', effect: [] }] }
      }
    },
    characters: { hero: { moveList: [{ scene_id: 'entry', entryId: 'walk' }] } },
    scenes: { entry: { routers: { main: { actions: ['open'], sprites: [] } } } },
    sprite: {}, itemInfo: {}, globalStates: {},
    templates: { requirements: {}, effects: {} }
  });
  const codes = doc.validateReferences().diagnostics.map(item => item.code);
  assert.ok(codes.includes('REF_MANAGE_CHAT_CHOICE_MISSING'));
  assert.ok(codes.includes('REF_MOVE_ENTRY_MISSING'));
});


test('validateReferences rejects character_move hooks when the character has no moveList', () => {
  const doc = createStudioDocument({
    actions: {
      open: {
        effect: [{
          type: 'manage_effect',
          inline: { space: 'character_move', in: 'enter', subtype: 'locked', target: 'hero', moveEntryId: 'walk', index: [0] }
        }]
      }
    },
    characters: { hero: {} },
    scenes: { entry: { routers: { main: { actions: ['open'] } } } },
    templates: { requirements: {}, effects: {} }
  });
  assert.ok(doc.validateReferences().diagnostics.some(item => item.code === 'REF_MOVE_ENTRY_MISSING'));
});

test('validateReferences parses the full chat choice ID after the first separator', () => {
  const doc = createStudioDocument({
    actions: {
      open: {
        effect: [{
          type: 'manage_effect',
          inline: { space: 'chat', in: 'block1:choice:variant', subtype: 'locked', target: 'chat1', index: [0] }
        }]
      }
    },
    chat: {
      chat1: {
        block: { block1: { choice_id: 'group1' } },
        choice: { group1: [{ id: 'choice:variant', effect: [] }] }
      }
    },
    scenes: { entry: { routers: { main: { actions: ['open'] } } } },
    templates: { requirements: {}, effects: {} }
  });
  assert.equal(
    doc.validateReferences().diagnostics.some(item => item.code === 'REF_MANAGE_CHAT_CHOICE_MISSING'),
    false
  );
});

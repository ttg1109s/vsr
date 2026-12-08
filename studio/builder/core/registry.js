/**
 * Stable engine dispatch capabilities. Detailed field-level contracts live in
 * effect-contracts.js; this file exposes the type/subtype index for consumers.
 */

export const REQUIREMENT_CAPABILITIES = Object.freeze({
  item: Object.freeze(['inventory', 'hand', 'usage']),
  state: Object.freeze([]),
  stats: Object.freeze(['characters', 'item']),
  // LogicSystem.checkSingle accepts sprite here, but ObjectRetrievers has no
  // sprite getter for set; the validator reports this as a runtime gap.
  set: Object.freeze(['scene', 'router', 'action', 'characters', 'chat', 'chat_choice', 'automation', 'sprite']),
  relationship: Object.freeze([]),
  action_count: Object.freeze([]),
  sprite: Object.freeze(['sprite']),
  impact: Object.freeze([])
});

export const REQUIREMENT_LOGIC = Object.freeze(['AND', 'OR', 'NOT', 'XOR', null]);
export const ACTION_COUNT_PHASES = Object.freeze(['normal', 'pass', 'fail', 'pwFailed']);

export const EFFECT_RUNNABLE_TYPES = Object.freeze([
  'effect', 'item', 'set', 'goto', 'characters', 'cms',
  'notify', 'vfx', 'manage_effect', 'timer', 'skip_all'
]);

// skip_all is handled as a control-flow payload inside effect.inline as well.
export const EFFECT_PAYLOAD_TYPES = Object.freeze([
  'item', 'set', 'goto', 'characters', 'cms',
  'notify', 'vfx', 'manage_effect', 'timer'
]);

export const EFFECT_CONTROL_TYPES = Object.freeze(['effect', 'skip_all']);

export const EFFECT_CAPABILITIES = Object.freeze({
  item: Object.freeze(['stats', 'add', 'remove', 'hand_off', 'hand_on', 'usage']),
  set: Object.freeze(['state', 'scene', 'router', 'automation', 'action', 'character', 'action_count', 'sprite']),
  goto: Object.freeze(['scene', 'router', 'chat', 'end', 'in_faker', 'out_faker']),
  characters: Object.freeze(['edit_stats', 'mng_stats', 'mng_items', 'moving']),
  cms: Object.freeze(['characters', 'routers']),
  notify: Object.freeze(['default', 'toast', 'modal']),
  // The engine delegates subtype support to presentation.vfx.exec.
  vfx: Object.freeze(['*']),
  manage_effect: Object.freeze(['locked', 'unlocked', 'add_effect', 'remove_effect']),
  timer: Object.freeze(['router', 'cooldown'])
});

export const REQUIREMENT_OPERATORS = Object.freeze([
  'has', '!has', '==', '!=', '>', '>=', '<', '<='
]);

export function getRequirementCapabilities(type) {
  return REQUIREMENT_CAPABILITIES[type] ?? null;
}

export function getEffectCapabilities(type) {
  return EFFECT_CAPABILITIES[type] ?? null;
}

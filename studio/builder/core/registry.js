/**
 * Runtime capability snapshot for the current VSR engine.
 *
 * This registry describes handlers observed in engine runtime code. It is
 * intentionally separate from JSON Schema: a schema-valid value is not
 * automatically guaranteed to have a runtime handler.
 */

export const REQUIREMENT_CAPABILITIES = Object.freeze({
  item: Object.freeze(['inventory', 'hand', 'usage']),
  state: Object.freeze([]),
  stats: Object.freeze(['characters', 'item']),
  set: Object.freeze(['scene', 'router', 'action', 'characters', 'chat', 'chat_choice', 'automation']),
  relationship: Object.freeze([]),
  action_count: Object.freeze([]),
  sprite: Object.freeze(['sprite']),
  impact: Object.freeze([])
});

export const REQUIREMENT_LOGIC = Object.freeze(['AND', 'OR', 'NOT', 'XOR', null]);

export const ACTION_COUNT_PHASES = Object.freeze([
  'normal', 'pass', 'fail', 'pwFailed'
]);

export const EFFECT_RUNNABLE_TYPES = Object.freeze([
  'effect', 'item', 'set', 'goto', 'characters', 'cms',
  'notify', 'vfx', 'manage_effect', 'timer', 'skip_all'
]);

export const EFFECT_PAYLOAD_TYPES = Object.freeze([
  'item', 'set', 'goto', 'characters', 'cms',
  'notify', 'vfx', 'manage_effect', 'timer'
]);

export const EFFECT_CONTROL_TYPES = Object.freeze(['effect', 'skip_all']);

export const EFFECT_CAPABILITIES = Object.freeze({
  item: Object.freeze([]),
  set: Object.freeze(['state', 'scene', 'router', 'automation', 'action', 'character', 'action_count', 'sprite']),
  goto: Object.freeze([]),
  characters: Object.freeze([]),
  cms: Object.freeze([]),
  notify: Object.freeze(['default', 'toast', 'modal']),
  vfx: Object.freeze([]),
  manage_effect: Object.freeze([]),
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

/**
 * Requirement check contracts derived from scenario.schema.json and
 * engine/modules/Logic.js. Runtime-required fields intentionally reflect
 * LogicSystem.checkSingle, not only JSON Schema's required arrays.
 */
export const REQUIREMENT_CONTRACTS = Object.freeze({
  item: Object.freeze({
    inventory: Object.freeze({
      required: ['op', 'value'],
      optional: ['broken'],
      operators: ['has', '!has'],
      value: 'item-id'
    }),
    hand: Object.freeze({
      required: ['op', 'value'],
      optional: ['broken'],
      operators: ['has', '!has', '=='],
      value: 'item-id-or-ordered-item-id-array'
    }),
    usage: Object.freeze({
      required: ['target', 'op', 'value'],
      operators: ['==', '!=', '>', '>=', '<', '<='],
      value: 'number'
    })
  }),
  state: Object.freeze({
    required: ['property', 'op', 'value'],
    value: 'global-state-native-value'
  }),
  stats: Object.freeze({
    required: ['subtype', 'target', 'property', 'field', 'op', 'value'],
    subtypes: ['characters', 'item'],
    fields: ['current', 'max'],
    operators: ['==', '!=', '>', '>=', '<', '<='],
    value: 'number'
  }),
  set: Object.freeze({
    required: ['subtype', 'target', 'property', 'op', 'value'],
    subtypes: ['scene', 'router', 'action', 'characters', 'chat', 'chat_choice', 'automation'],
    value: 'set-property-native-value'
  }),
  relationship: Object.freeze({
    required: ['target', 'character', 'op', 'value'],
    operators: ['has', '!has'],
    value: 'relationship-tag'
  }),
  action_count: Object.freeze({
    required: ['target', 'phase', 'op', 'value'],
    phases: ['normal', 'pass', 'fail', 'pwFailed'],
    operators: ['==', '!=', '>', '>=', '<', '<='],
    value: 'non-negative-safe-integer'
  }),
  sprite: Object.freeze({
    required: ['subtype', 'target', 'property', 'op', 'value'],
    subtypes: ['sprite'],
    properties: ['state', 'layer', 'position'],
    positionFields: ['x', 'y', 'z', 'r', 's'],
    operatorsByProperty: {
      state: ['==', '!='],
      layer: ['==', '!=', '>', '>=', '<', '<='],
      position: ['==', '!=', '>', '>=', '<', '<=']
    },
    value: 'property-dependent'
  }),
  impact: Object.freeze({
    required: ['target', 'property', 'op', 'value'],
    properties: ['target', 'physics'],
    operatorsByProperty: { target: ['==', '!='], physics: ['==', '!='] },
    value: 'string-for-target-boolean-for-physics'
  })
});

export function getRequirementContract(type, subtype) {
  const contract = REQUIREMENT_CONTRACTS[type];
  if (!contract) return null;
  if (type === 'item') return contract[subtype] || null;
  return contract;
}

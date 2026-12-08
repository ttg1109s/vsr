import { cloneJson, isRecord } from './json.js';
import { diagnostic, validationResult } from './diagnostics.js';
import { validateRequirementNode } from './requirement.js';
import { validateRunnableList } from './effect.js';

/**
 * Small document facade. It owns a JSON-safe copy and never mutates the
 * caller's object. Full scenario validation remains delegated to the engine.
 */
export function createStudioDocument(scenario) {
  if (!isRecord(scenario)) throw new TypeError('Scenario root must be an object.');
  const data = cloneJson(scenario);

  return Object.freeze({
    toJSON: () => cloneJson(data),
    get: path => {
      if (path === '' || path === '$') return cloneJson(data);
      const value = path.replace(/^\$\.?/, '').split('.').filter(Boolean)
        .reduce((current, key) => current?.[key], data);
      return value === undefined ? undefined : cloneJson(value);
    },
    validateRequirement: (node, options = {}) => validateRequirementNode(node, {
      templates: data.templates?.requirements || {},
      ...options
    }),
    validateEffects: (list, options = {}) => validateRunnableList(list, {
      templates: data.templates?.effects || {},
      validateRequirement: (node, reqOptions) => validateRequirementNode(node, {
        templates: data.templates?.requirements || {},
        ...reqOptions
      }),
      ...options
    }),
    validateReferences: () => validationResult(validateDocumentReferences(data))
  });
}

function validateDocumentReferences(scenario) {
  const diagnostics = [];
  const add = (code, message, path) => diagnostics.push(diagnostic({
    code, message, path, source: 'references'
  }));

  const actions = scenario.actions || {};
  const sprites = scenario.sprite || {};
  const scenes = scenario.scenes || {};

  for (const [sceneId, scene] of Object.entries(scenes)) {
    for (const [routerId, router] of Object.entries(scene?.routers || {})) {
      for (const [index, actionId] of (router?.actions || []).entries()) {
        if (typeof actionId === 'string' && !Object.hasOwn(actions, actionId)) {
          add('REF_ACTION_MISSING', `Router '${routerId}' tham chiếu Action không tồn tại '${actionId}'.`, `scenes.${sceneId}.routers.${routerId}.actions[${index}]`);
        }
      }
      for (const [index, spriteId] of (router?.sprites || []).entries()) {
        if (typeof spriteId === 'string' && !Object.hasOwn(sprites, spriteId)) {
          add('REF_SPRITE_MISSING', `Router '${routerId}' tham chiếu Sprite không tồn tại '${spriteId}'.`, `scenes.${sceneId}.routers.${routerId}.sprites[${index}]`);
        }
      }
    }
  }
  return diagnostics;
}

import { cloneJson, isRecord, isNonEmptyString } from './json.js';
import { diagnostic, validationResult } from './diagnostics.js';
import { validateRequirementNode } from './requirement.js';
import { validateRunnableList } from './effect.js';
import { EFFECT_RUNNABLE_TYPES } from './registry.js';

const RUNNABLE_TYPES = new Set(EFFECT_RUNNABLE_TYPES);
const RESOLVER = /^\$[A-Za-z_][A-Za-z0-9_]*\(/;
const isDynamic = value => typeof value === 'string' && RESOLVER.test(value);
const has = (object, key) => Object.hasOwn(object || {}, key);

function routerIds(scenario) {
  return new Set(Object.values(scenario.scenes || {}).flatMap(scene =>
    Object.keys(scene?.routers || {})
  ));
}

function validateRequirementReferences(node, scenario, path, diagnostics, templates, stack = new Set()) {
  const add = (code, message, at, severity = 'error') => diagnostics.push(
    diagnostic({ code, message, path: at, severity, source: 'references' })
  );
  if (!isRecord(node)) return;

  if (typeof node.ref === 'string') {
    if (stack.has(node.ref)) return;
    const next = new Set(stack);
    next.add(node.ref);
    if (has(templates, node.ref)) {
      validateRequirementReferences(templates[node.ref], scenario,
        `templates.requirements.${node.ref}`, diagnostics, templates, next);
    }
    return;
  }
  if (Array.isArray(node.check)) {
    node.check.forEach((child, index) => validateRequirementReferences(
      child, scenario, `${path}.check[${index}]`, diagnostics, templates, stack
    ));
    return;
  }

  const target = node.target;
  const staticTarget = !isDynamic(target);
  const characters = scenario.characters || {};
  const items = scenario.itemInfo || {};
  const scenes = scenario.scenes || {};
  const actions = scenario.actions || {};
  const chats = scenario.chat || {};
  const routers = routerIds(scenario);
  const characterExists = id => id === 'player' || has(characters, id);

  if (node.type === 'state' && node.property && !has(scenario.globalStates, node.property)) {
    add('REF_GLOBAL_STATE_MISSING', `Global State không tồn tại: '${node.property}'.`, `${path}.property`);
  }
  if (node.type === 'item') {
    if (node.subtype === 'usage' && staticTarget && !has(items, target)) {
      add('REF_ITEM_MISSING', `Item không tồn tại: '${target}'.`, `${path}.target`);
    }
    if (['inventory', 'hand'].includes(node.subtype)) {
      const ids = Array.isArray(node.value) ? node.value : [node.value];
      ids.forEach((id, index) => {
        if (typeof id === 'string' && !isDynamic(id) && !has(items, id)) {
          add('REF_ITEM_MISSING', `Item không tồn tại: '${id}'.`, Array.isArray(node.value) ? `${path}.value[${index}]` : `${path}.value`);
        }
      });
    }
  }
  if (node.type === 'stats' && staticTarget) {
    const collection = node.subtype === 'characters' ? characters : items;
    if (!has(collection, target)) add('REF_STATS_OWNER_MISSING', `Đối tượng stats không tồn tại: '${target}'.`, `${path}.target`);
    else if (node.property && collection[target]?.stats && !has(collection[target].stats, node.property)) {
      add('REF_STAT_MISSING', `Stat không tồn tại: '${node.property}'.`, `${path}.property`);
    }
  }
  if (node.type === 'set' && staticTarget) {
    const exists = {
      scene: () => has(scenes, target),
      router: () => routers.has(target),
      action: () => has(actions, target),
      characters: () => characterExists(target),
      chat: () => has(chats, target),
      chat_choice: () => Object.values(chats).some(chat => has(chat?.choice, target)),
      automation: () => has(scenario.templates?.automation, target),
      sprite: () => has(scenario.sprite, target)
    }[node.subtype];
    if (exists && !exists()) add('REF_SET_TARGET_MISSING', `set.${node.subtype} target không tồn tại: '${target}'.`, `${path}.target`);
  }
  if (node.type === 'relationship') {
    if (staticTarget && !characterExists(target)) add('REF_CHARACTER_MISSING', `Character không tồn tại: '${target}'.`, `${path}.target`);
    if (typeof node.character === 'string' && !isDynamic(node.character) && !characterExists(node.character)) {
      add('REF_CHARACTER_MISSING', `Character không tồn tại: '${node.character}'.`, `${path}.character`);
    }
  }
  if (node.type === 'action_count' && staticTarget && !has(actions, target)) {
    add('REF_ACTION_MISSING', `Action không tồn tại: '${target}'.`, `${path}.target`);
  }
  if (['sprite', 'impact'].includes(node.type) && staticTarget && !has(scenario.sprite, target)) {
    add('REF_SPRITE_MISSING', `Sprite không tồn tại: '${target}'.`, `${path}.target`);
  }
}

function validateEffectReferences(runnable, scenario, path, diagnostics) {
  const add = (code, message, at) => diagnostics.push(
    diagnostic({ code, message, path: at, source: 'references' })
  );
  if (!isRecord(runnable)) return;
  const type = runnable.type;
  const target = runnable.target;
  if (typeof target === 'string' && !isDynamic(target)) {
    if (type === 'item' && !has(scenario.itemInfo, target)) add('REF_ITEM_MISSING', `Item không tồn tại: '${target}'.`, `${path}.target`);
    if (type === 'characters' && target !== 'player' && !has(scenario.characters, target)) add('REF_CHARACTER_MISSING', `Character không tồn tại: '${target}'.`, `${path}.target`);
    if (type === 'set') {
      const exists = {
        state: () => has(scenario.globalStates, target),
        scene: () => has(scenario.scenes, target),
        router: () => routerIds(scenario).has(target),
        action: () => has(scenario.actions, target),
        character: () => target === 'player' || has(scenario.characters, target),
        sprite: () => has(scenario.sprite, target),
        automation: () => has(scenario.templates?.automation, target)
      }[runnable.subtype];
      if (exists && !exists()) add('REF_EFFECT_TARGET_MISSING', `set.${runnable.subtype} target không tồn tại: '${target}'.`, `${path}.target`);
    }
    if (type === 'goto') {
      const exists = {
        scene: () => has(scenario.scenes, target),
        router: () => routerIds(scenario).has(target),
        chat: () => has(scenario.chat, target),
        end: () => has(scenario.endings, target),
        in_faker: () => target === 'player' || has(scenario.characters, target)
      }[runnable.subtype];
      if (exists && !exists()) add('REF_GOTO_TARGET_MISSING', `goto.${runnable.subtype} target không tồn tại: '${target}'.`, `${path}.target`);
    }
  }
  if (type === 'characters' && typeof runnable.source === 'string' &&
      !isDynamic(runnable.source) && runnable.source !== 'player' &&
      !has(scenario.characters, runnable.source)) {
    add('REF_CHARACTER_SOURCE_MISSING', `Source Character không tồn tại: '${runnable.source}'.`, `${path}.source`);
  }
  if (type === 'cms' && typeof runnable.id === 'string' && !isDynamic(runnable.id)) {
    const collection = runnable.table === 'characters' ? scenario.characters : scenario.scenes;
    if (runnable.table === 'characters' && runnable.id !== 'player' && !has(collection, runnable.id)) {
      add('REF_CMS_TARGET_MISSING', `CMS Character không tồn tại: '${runnable.id}'.`, `${path}.id`);
    }
  }
  if (type === 'effect' && isNonEmptyString(runnable.ref)) return;
  if (type === 'effect' && isRecord(runnable.inline) && isNonEmptyString(runnable.inline.type)) {
    validateEffectReferences(runnable.inline, scenario, `${path}.inline`, diagnostics);
  }
  if (type === 'effect' && Array.isArray(runnable.inline)) {
    runnable.inline.forEach((child, index) => validateEffectReferences(child, scenario, `${path}.inline[${index}]`, diagnostics));
  }
  if (type === 'manage_effect' && isRecord(runnable.inline) && runnable.inline.subtype === 'add_effect') {
    validateEffectReferences(runnable.inline.content, scenario, `${path}.inline.content`, diagnostics);
  }
}

function scanScenario(scenario) {
  const diagnostics = [];
  const templates = scenario.templates?.requirements || {};
  const effectTemplates = scenario.templates?.effects || {};
  const add = (code, message, path, severity = 'error') => diagnostics.push(
    diagnostic({ code, message, path, severity, source: 'references' })
  );

  for (const [id, template] of Object.entries(templates)) {
    const result = validateRequirementNode(template, { templates, path: `templates.requirements.${id}` });
    diagnostics.push(...result.diagnostics);
    validateRequirementReferences(template, scenario, `templates.requirements.${id}`, diagnostics, templates);
  }

  const validateEffects = (list, path) => {
    const result = validateRunnableList(list, {
      path,
      templates: effectTemplates,
      validateRequirement: (req, reqOptions) => validateRequirementNode(req, {
        templates,
        ...reqOptions
      })
    });
    diagnostics.push(...result.diagnostics);
    const inspect = (runnable, runnablePath) => {
      if (!isRecord(runnable)) return;
      if (isRecord(runnable.req)) validateRequirementReferences(runnable.req, scenario, `${runnablePath}.req`, diagnostics, templates);
      if (runnable.type === 'effect') {
        if (Array.isArray(runnable.inline)) runnable.inline.forEach((child, index) => inspect(child, `${runnablePath}.inline[${index}]`));
        else if (isRecord(runnable.inline)) inspect(runnable.inline, `${runnablePath}.inline`);
      }
      if (runnable.type === 'manage_effect' && runnable.inline?.subtype === 'add_effect') inspect(runnable.inline.content, `${runnablePath}.inline.content`);
      validateEffectReferences(runnable, scenario, runnablePath, diagnostics);
    };
    list.forEach((runnable, index) => inspect(runnable, `${path}[${index}]`));
  };

  for (const [id, template] of Object.entries(effectTemplates)) {
    if (Array.isArray(template)) validateEffects(template, `templates.effects.${id}`);
    else validateEffects([{ type: 'effect', inline: template }], `templates.effects.${id}`);
  }

  const walk = (value, path = '$') => {
    if (Array.isArray(value)) {
      if (value.some(item => isRecord(item) && RUNNABLE_TYPES.has(item.type))) {
        validateEffects(value, path);
        return;
      }
      value.forEach((child, index) => walk(child, `${path}[${index}]`));
      return;
    }
    if (!isRecord(value)) return;
    for (const [key, child] of Object.entries(value)) {
      if (path === ' = path === '$' ? key : `${path}.${key}`;
      if (key === 'req' && isRecord(child)) {
        const result = validateRequirementNode(child, { templates, path: childPath });
        diagnostics.push(...result.diagnostics);
        validateRequirementReferences(child, scenario, childPath, diagnostics, templates);
        continue;
      }
      walk(child, childPath);
    }
  };
  walk(scenario);

  const actions = scenario.actions || {};
  const sprites = scenario.sprite || {};
  for (const [sceneId, scene] of Object.entries(scenario.scenes || {})) {
    const parentId = scene?.meta?.parentScene;
    if (parentId && !has(scenario.scenes, parentId)) add('REF_SCENE_PARENT_MISSING', `Parent Scene không tồn tại: '${parentId}'.`, `scenes.${sceneId}.meta.parentScene`);
    for (const [routerId, router] of Object.entries(scene?.routers || {})) {
      for (const [index, actionId] of (router?.actions || []).entries()) {
        if (typeof actionId === 'string' && !has(actions, actionId)) {
          add('REF_ACTION_MISSING', `Router tham chiếu Action không tồn tại '${actionId}'.`, `scenes.${sceneId}.routers.${routerId}.actions[${index}]`);
        }
      }
      for (const [index, spriteId] of (router?.sprites || []).entries()) {
        if (typeof spriteId === 'string' && !has(sprites, spriteId)) {
          add('REF_SPRITE_MISSING', `Router tham chiếu Sprite không tồn tại '${spriteId}'.`, `scenes.${sceneId}.routers.${routerId}.sprites[${index}]`);
        }
      }
    }
  }
  return diagnostics;
}

/**
 * Scenario facade. The caller's input is copied and never mutated.
 * Validation is static: this module does not execute engine effects or
 * evaluate Requirements against live runtime state.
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
    validateReferences: () => validationResult(scanScenario(data)),
    validateAll: () => validationResult(scanScenario(data))
  });
}
 && key === 'templates') continue;
      const childPath = path === '$' ? key : `${path}.${key}`;
      if (key === 'req' && isRecord(child)) {
        const result = validateRequirementNode(child, { templates, path: childPath });
        diagnostics.push(...result.diagnostics);
        validateRequirementReferences(child, scenario, childPath, diagnostics, templates);
        continue;
      }
      walk(child, childPath);
    }
  };
  walk(scenario);

  const actions = scenario.actions || {};
  const sprites = scenario.sprite || {};
  for (const [sceneId, scene] of Object.entries(scenario.scenes || {})) {
    const parentId = scene?.meta?.parentScene;
    if (parentId && !has(scenario.scenes, parentId)) add('REF_SCENE_PARENT_MISSING', `Parent Scene không tồn tại: '${parentId}'.`, `scenes.${sceneId}.meta.parentScene`);
    for (const [routerId, router] of Object.entries(scene?.routers || {})) {
      for (const [index, actionId] of (router?.actions || []).entries()) {
        if (typeof actionId === 'string' && !has(actions, actionId)) {
          add('REF_ACTION_MISSING', `Router tham chiếu Action không tồn tại '${actionId}'.`, `scenes.${sceneId}.routers.${routerId}.actions[${index}]`);
        }
      }
      for (const [index, spriteId] of (router?.sprites || []).entries()) {
        if (typeof spriteId === 'string' && !has(sprites, spriteId)) {
          add('REF_SPRITE_MISSING', `Router tham chiếu Sprite không tồn tại '${spriteId}'.`, `scenes.${sceneId}.routers.${routerId}.sprites[${index}]`);
        }
      }
    }
  }
  return diagnostics;
}

/**
 * Scenario facade. The caller's input is copied and never mutated.
 * Validation is static: this module does not execute engine effects or
 * evaluate Requirements against live runtime state.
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
    validateReferences: () => validationResult(scanScenario(data)),
    validateAll: () => validationResult(scanScenario(data))
  });
}

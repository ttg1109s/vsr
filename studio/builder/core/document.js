import { cloneJson, isRecord, isNonEmptyString } from './json.js';
import { diagnostic, validationResult } from './diagnostics.js';
import { validateRequirementNode } from './requirement.js';
import { validateRunnableList } from './effect.js';
import { EFFECT_RUNNABLE_TYPES } from './registry.js';

const RUNNABLE_TYPES = new Set(EFFECT_RUNNABLE_TYPES);
const RESOLVER = /^\$[A-Za-z_][A-Za-z0-9_]*\(/;
const isDynamic = value => typeof value === 'string' && RESOLVER.test(value);
const has = (object, key) => Object.hasOwn(object || {}, key);

function parseJsonPath(path) {
  const source = String(path).replace(/^\$\.?/, '');
  if (!source) return [];
  const tokens = [];
  const pattern = /(?:^|\.)([^.[\]]+)|\[(\d+)\]|\[("(?:\\.|[^"])*")\]/g;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    if (match[1] !== undefined) tokens.push(match[1]);
    else if (match[2] !== undefined) tokens.push(Number(match[2]));
    else tokens.push(JSON.parse(match[3]));
  }
  return tokens;
}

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
    if (!has(templates, node.ref)) {
      add('REF_REQUIREMENT_TEMPLATE_MISSING', `Requirement template không tồn tại: '${node.ref}'.`, `${path}.ref`);
      return;
    }
    if (stack.has(node.ref)) {
      add('REF_REQUIREMENT_TEMPLATE_CYCLE', `Requirement template cycle tại '${node.ref}'.`, `${path}.ref`);
      return;
    }
    const next = new Set(stack);
    next.add(node.ref);
    validateRequirementReferences(templates[node.ref], scenario,
      `templates.requirements.${node.ref}`, diagnostics, templates, next);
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
          const valuePath = Array.isArray(node.value) ? `${path}.value[${index}]` : `${path}.value`;
          add('REF_ITEM_MISSING', `Item không tồn tại: '${id}'.`, valuePath);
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
      automation: () => has(scenario.templates?.automation, target)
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

function validateEffectReferences(runnable, scenario, path, diagnostics, effectTemplates) {
  const add = (code, message, at) => diagnostics.push(
    diagnostic({ code, message, path: at, source: 'references' })
  );
  if (!isRecord(runnable)) return;
  const { type, target } = runnable;
  if (type === 'effect' && typeof runnable.ref === 'string' && !has(effectTemplates, runnable.ref)) {
    add('REF_EFFECT_TEMPLATE_MISSING', `Effect template không tồn tại: '${runnable.ref}'.`, `${path}.ref`);
  }
  const staticTarget = typeof target === 'string' && !isDynamic(target);
  const routers = routerIds(scenario);

  if (staticTarget) {
    if (type === 'item' && !has(scenario.itemInfo, target)) add('REF_ITEM_MISSING', `Item không tồn tại: '${target}'.`, `${path}.target`);
    if (type === 'characters' && target !== 'player' && !has(scenario.characters, target)) add('REF_CHARACTER_MISSING', `Character không tồn tại: '${target}'.`, `${path}.target`);
    if (type === 'set') {
      const exists = {
        state: () => has(scenario.globalStates, target),
        scene: () => has(scenario.scenes, target),
        router: () => routers.has(target),
        action: () => has(scenario.actions, target),
        character: () => target === 'player' || has(scenario.characters, target),
        sprite: () => has(scenario.sprite, target),
        automation: () => has(scenario.templates?.automation, target),
        action_count: () => has(scenario.actions, target)
      }[runnable.subtype];
      if (exists && !exists()) add('REF_EFFECT_TARGET_MISSING', `set.${runnable.subtype} target không tồn tại: '${target}'.`, `${path}.target`);
    }
    if (type === 'goto') {
      const exists = {
        scene: () => has(scenario.scenes, target),
        router: () => routers.has(target),
        chat: () => has(scenario.chat, target),
        end: () => has(scenario.endings, target),
        in_faker: () => target === 'player' || has(scenario.characters, target)
      }[runnable.subtype];
      if (exists && !exists()) add('REF_GOTO_TARGET_MISSING', `goto.${runnable.subtype} target không tồn tại: '${target}'.`, `${path}.target`);
    }
  }

  if (type === 'characters' && runnable.subtype === 'moving' &&
      runnable.property === 'moveList') {
    const entries = runnable.exec === 'set' && Array.isArray(runnable.value)
      ? runnable.value
      : ['add', 'replace'].includes(runnable.exec) && isRecord(runnable.value)
        ? [runnable.value] : [];
    entries.forEach((entry, index) => {
      if (typeof entry?.scene_id === 'string' && !isDynamic(entry.scene_id) &&
          !has(scenario.scenes, entry.scene_id)) {
        const valuePath = runnable.exec === 'set'
          ? `${path}.value[${index}].scene_id`
          : `${path}.value.scene_id`;
        add('REF_MOVE_SCENE_MISSING', `Move entry Scene không tồn tại: '${entry.scene_id}'.`, valuePath);
      }
    });
  }
  if (type === 'characters' && runnable.subtype === 'mng_items' &&
      typeof runnable.value === 'string' && !isDynamic(runnable.value) &&
      !has(scenario.itemInfo, runnable.value)) {
    add('REF_ITEM_MISSING', `Item không tồn tại: '${runnable.value}'.`, `${path}.value`);
  }
  if (type === 'characters' && typeof runnable.source === 'string' &&
      !isDynamic(runnable.source) && runnable.source !== 'player' &&
      !has(scenario.characters, runnable.source)) {
    add('REF_CHARACTER_SOURCE_MISSING', `Source Character không tồn tại: '${runnable.source}'.`, `${path}.source`);
  }

  if (type === 'cms' && typeof runnable.id === 'string' && !isDynamic(runnable.id)) {
    if (runnable.table === 'characters' && runnable.id !== 'player' && !has(scenario.characters, runnable.id)) {
      add('REF_CMS_TARGET_MISSING', `CMS Character không tồn tại: '${runnable.id}'.`, `${path}.id`);
    }
    if (runnable.table === 'routers' && !routers.has(runnable.id)) {
      add('REF_CMS_TARGET_MISSING', `CMS Router không tồn tại: '${runnable.id}'.`, `${path}.id`);
    }
  }
  if (type === 'timer' && staticTarget) {
    const exists = runnable.subtype === 'router'
      ? routers.has(target)
      : runnable.subtype === 'cooldown' ? has(scenario.actions, target) : true;
    if (!exists) add('REF_TIMER_TARGET_MISSING', `timer.${runnable.subtype} target không tồn tại: '${target}'.`, `${path}.target`);
  }
  if (type === 'cms' && runnable.table === 'characters' && runnable.column === 'relationship') {
    const pairs = ['add', 'insert', 'remove'].includes(runnable.method) && Array.isArray(runnable.value) ? [runnable.value]
      : runnable.method === 'set' && Array.isArray(runnable.value) ? runnable.value : [];
    pairs.forEach((pair, index) => {
      const characterId = Array.isArray(pair) ? pair[1] : undefined;
      if (typeof characterId === 'string' && !isDynamic(characterId) &&
          characterId !== 'player' && !has(scenario.characters, characterId)) {
        add('REF_CHARACTER_MISSING', `CMS relationship Character không tồn tại: '${characterId}'.`,
          runnable.method === 'set' ? `${path}.value[${index}][1]` : `${path}.value[1]`);
      }
    });
  }
  if (type === 'cms' && runnable.table === 'characters' && runnable.column === 'met') {
    const metId = typeof runnable.value === 'string' ? runnable.value.split(':')[0] : runnable.value?.id;
    if (['add', 'remove', 'set', 'insert'].includes(runnable.method) &&
        typeof metId === 'string' && !isDynamic(metId) &&
        metId !== 'player' && !has(scenario.characters, metId)) {
      add('REF_CHARACTER_MISSING', `CMS met Character không tồn tại: '${metId}'.`, `${path}.value`);
    }
  }
  if (type === 'cms' && runnable.table === 'routers' && runnable.column === 'actions') {
    const ids = runnable.method === 'set' && Array.isArray(runnable.value)
      ? runnable.value
      : ['add', 'remove', 'insert'].includes(runnable.method) ? [runnable.value] : [];
    ids.forEach((id, index) => {
      if (typeof id === 'string' && !isDynamic(id) && !has(scenario.actions, id)) {
        add('REF_ACTION_MISSING', `CMS Router Action không tồn tại: '${id}'.`,
          Array.isArray(runnable.value) ? `${path}.value[${index}]` : `${path}.value`);
      }
    });
  }
  if (type === 'manage_effect' && isRecord(runnable.inline)) {
    const cfg = runnable.inline;
    const exists = {
      router: () => routers.has(cfg.target),
      character: () => cfg.target === 'player' || has(scenario.characters, cfg.target),
      action: () => has(scenario.actions, cfg.target),
      chat: () => has(scenario.chat, cfg.target),
      item: () => has(scenario.itemInfo, cfg.target),
      character_move: () => cfg.target === 'player' || has(scenario.characters, cfg.target)
    }[cfg.space];
    if (exists && typeof cfg.target === 'string' && !isDynamic(cfg.target) && !exists()) {
      add('REF_MANAGE_TARGET_MISSING', `manage_effect ${cfg.space} target không tồn tại: '${cfg.target}'.`, `${path}.inline.target`);
    }
    if (cfg.space === 'chat' && typeof cfg.target === 'string' && !isDynamic(cfg.target) &&
        typeof cfg.in === 'string' && cfg.in.includes(':') && has(scenario.chat, cfg.target)) {
      const separator = cfg.in.indexOf(':');
      const blockId = cfg.in.slice(0, separator);
      const choiceId = cfg.in.slice(separator + 1);
      const chat = scenario.chat[cfg.target];
      const block = chat?.block?.[blockId];
      if (!block) {
        add('REF_MANAGE_CHAT_BLOCK_MISSING', `manage_effect chat block không tồn tại: '${blockId}'.`, `${path}.inline.in`);
      } else {
        const choices = chat.choice?.[block.choice_id];
        if (!Array.isArray(choices) || !choices.some(choice => choice?.id === choiceId)) {
          add('REF_MANAGE_CHAT_CHOICE_MISSING', `manage_effect chat choice không tồn tại: '${choiceId}'.`, `${path}.inline.in`);
        }
      }
    }
    if (cfg.space === 'character_move' && typeof cfg.target === 'string' && !isDynamic(cfg.target) &&
        typeof cfg.moveEntryId === 'string' && has(scenario.characters, cfg.target)) {
      const moveList = scenario.characters[cfg.target]?.moveList;
      if (!Array.isArray(moveList) || !moveList.some(entry => entry?.entryId === cfg.moveEntryId)) {
        add('REF_MOVE_ENTRY_MISSING', `Move Entry không tồn tại: '${cfg.moveEntryId}'.`, `${path}.inline.moveEntryId`);
      }
    }
  }
}

function scanScenario(scenario, includeStructure = true) {
  const diagnostics = [];
  const requirementTemplates = scenario.templates?.requirements || {};
  const effectTemplates = scenario.templates?.effects || {};
  const add = (code, message, path, severity = 'error') => diagnostics.push(
    diagnostic({ code, message, path, severity, source: 'references' })
  );

  for (const [id, template] of Object.entries(requirementTemplates)) {
    if (includeStructure) {
      const result = validateRequirementNode(template, {
        templates: requirementTemplates,
        path: `templates.requirements.${id}`
      });
      diagnostics.push(...result.diagnostics);
    }
    validateRequirementReferences(template, scenario,
      `templates.requirements.${id}`, diagnostics, requirementTemplates);
  }

  const validateEffects = (list, listPath) => {
    if (includeStructure) {
      const result = validateRunnableList(list, {
        path: listPath,
        templates: effectTemplates,
        validateRequirement: (req, reqOptions) => validateRequirementNode(req, {
          templates: requirementTemplates,
          ...reqOptions
        })
      });
      diagnostics.push(...result.diagnostics);
    }
    if (!Array.isArray(list)) return;

    const inspect = (runnable, runnablePath) => {
      if (!isRecord(runnable)) return;
      if (Object.hasOwn(runnable, 'req')) {
        validateRequirementReferences(runnable.req, scenario,
          `${runnablePath}.req`, diagnostics, requirementTemplates);
      }
      if (runnable.type === 'effect') {
        if (Array.isArray(runnable.inline)) {
          runnable.inline.forEach((child, index) => inspect(child, `${runnablePath}.inline[${index}]`));
        } else if (isRecord(runnable.inline)) {
          inspect(runnable.inline, `${runnablePath}.inline`);
        }
      }
      if (runnable.type === 'manage_effect' && runnable.inline?.subtype === 'add_effect') {
        inspect(runnable.inline.content, `${runnablePath}.inline.content`);
      }
      validateEffectReferences(runnable, scenario, runnablePath, diagnostics, effectTemplates);
    };
    list.forEach((runnable, index) => inspect(runnable, `${listPath}[${index}]`));
  };

  for (const [id, template] of Object.entries(effectTemplates)) {
    validateEffects(template, `templates.effects.${id}`);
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
      if (path === '$' && key === 'templates') continue;
      const childPath = path === '$' ? key : `${path}.${key}`;
      if (key === 'req') {
        if (includeStructure) {
          const result = validateRequirementNode(child, {
            templates: requirementTemplates,
            path: childPath
          });
          diagnostics.push(...result.diagnostics);
        }
        validateRequirementReferences(child, scenario, childPath,
          diagnostics, requirementTemplates);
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
    if (parentId && !has(scenario.scenes, parentId)) {
      add('REF_SCENE_PARENT_MISSING', `Parent Scene không tồn tại: '${parentId}'.`,
        `scenes.${sceneId}.meta.parentScene`);
    }
    for (const [routerId, router] of Object.entries(scene?.routers || {})) {
      for (const [index, actionId] of (router?.actions || []).entries()) {
        if (typeof actionId === 'string' && !has(actions, actionId)) {
          add('REF_ACTION_MISSING', `Router tham chiếu Action không tồn tại '${actionId}'.`,
            `scenes.${sceneId}.routers.${routerId}.actions[${index}]`);
        }
      }
      for (const [index, spriteId] of (router?.sprites || []).entries()) {
        if (typeof spriteId === 'string' && !has(sprites, spriteId)) {
          add('REF_SPRITE_MISSING', `Router tham chiếu Sprite không tồn tại '${spriteId}'.`,
            `scenes.${sceneId}.routers.${routerId}.sprites[${index}]`);
        }
      }
    }
  }
  return diagnostics;
}

/**
 * Scenario facade. The caller's input is copied and never mutated.
 * Validation is static: this module does not execute effects or evaluate
 * Requirements against live runtime state.
 */
export function createStudioDocument(scenario) {
  if (!isRecord(scenario)) throw new TypeError('Scenario root must be an object.');
  const data = cloneJson(scenario);

  return Object.freeze({
    toJSON: () => cloneJson(data),
    get: path => {
      if (path === '' || path === '$') return cloneJson(data);
      const value = parseJsonPath(path).reduce((current, key) => current?.[key], data);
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
    validateReferences: () => validationResult(scanScenario(data, false)),
    validateAll: () => validationResult(scanScenario(data, true))
  });
}

import { diagnostic, validationResult } from './diagnostics.js';
import { isRecord, isNonEmptyString, joinPath } from './json.js';
import {
  EFFECT_RUNNABLE_TYPES,
  EFFECT_PAYLOAD_TYPES
} from './registry.js';
import {
  EFFECT_CONTRACTS,
  EFFECT_COMMON_WRAPPER_FIELDS,
  EFFECT_WRAPPER_FIELDS,
  getEffectContract,
  MANAGE_EFFECT_CONTRACT
} from './effect-contracts.js';

const RUNNABLE_TYPES = new Set(EFFECT_RUNNABLE_TYPES);
const PAYLOAD_TYPES = new Set(EFFECT_PAYLOAD_TYPES);
const RESOLVER = /^\$[A-Za-z_][A-Za-z0-9_]*\(/;

const isResolver = value => typeof value === 'string' && RESOLVER.test(value);
const isIntegerIndex = value => Number.isSafeInteger(value) && value >= 0;
const isIndex = value => isIntegerIndex(value) ||
  (Array.isArray(value) && value.every(isIntegerIndex));

export function createRunnable(type = 'set', fields = {}) {
  return { type, ...fields };
}

export function createEffectReference(ref, fields = {}) {
  return { type: 'effect', ref, ...fields };
}

export function createInlineEffect(inline, fields = {}) {
  return { type: 'effect', inline, ...fields };
}

export function createRunnableList(items = []) {
  return Array.isArray(items) ? items : [];
}

/**
 * Create an editable payload skeleton for a concrete engine handler branch.
 * Empty IDs/text are deliberate placeholders; validateRunnableList reports
 * them until the author supplies real values.
 */
export function createEffectPayload(type, subtype, fields = {}) {
  if (type === 'skip_all') return { type, ...fields };
  if (type === 'notify' && subtype === undefined) subtype = 'toast';
  if (type === 'manage_effect') {
    return { type, inline: { space: 'router', in: 'enter', subtype: 'locked', target: '', index: [0] }, ...fields };
  }
  const contract = getEffectContract(type, subtype);
  if (!contract) throw new RangeError(`Unsupported effect contract: ${type}.${String(subtype)}`);

  let base = type === 'cms' ? { type, table: subtype } : { type, subtype };
  const skeletons = {
    item: {
      stats: { target: '', property: '', value: 0, exec: 'adjust', field: 'current' },
      add: { target: '' }, remove: { target: '' }, hand_off: { target: '' },
      hand_on: { target: '' }, usage: { target: '', value: 1 }
    },
    set: {
      state: { target: '', value: 0, dataType: 'int', operation: 'adjust' },
      scene: { target: '', property: '', value: '' },
      router: { property: '', value: '' },
      automation: { target: '', property: '', value: '' },
      action: { target: '', property: '', value: '' },
      character: { target: '', property: '', value: '' },
      action_count: { target: '', phase: 'normal', value: 0 },
      sprite: { target: '', property: 'state', value: '' }
    },
    goto: {
      scene: { target: '' }, router: { target: '' }, chat: { target: '' },
      end: { target: '' }, in_faker: { target: '' }, out_faker: {}
    },
    characters: {
      edit_stats: { target: '', property: '', value: 0, field: 'current', mode: 'adjust' },
      mng_stats: { target: '', exec: 'add', property: '', value: '' },
      mng_items: { target: '', exec: 'transfer', source: '', value: '' },
      moving: { target: '', exec: 'set', property: 'move', value: 'random' }
    },
    cms: {
      characters: { id: '', column: 'relationship', method: 'add', value: ['', ''] },
      routers: { id: '', column: 'actions', method: 'add', value: '' }
    },
    notify: {
      default: { text: '', title: 'Notice', level: 'info' },
      toast: { text: '', title: 'Notice', level: 'info' },
      modal: { text: '', title: 'Notice', level: 'info' }
    },
    vfx: { '*': { target: '', value: '', control: 'start' } },
    timer: {
      router: { target: '', control: 'pause' },
      cooldown: { target: '', control: 'pause' }
    }
  };
  base = { ...base, ...(skeletons[type]?.[subtype] || skeletons[type]?.['*'] || {}) };
  const result = { ...base, ...fields };

  // Reconcile defaults when a caller selects a conditional branch.
  if (type === 'set' && subtype === 'state') {
    if (['bool', 'str'].includes(result.dataType) && !Object.hasOwn(fields, 'operation')) delete result.operation;
    if (result.dataType === 'bool' && !Object.hasOwn(fields, 'value')) result.value = false;
    if (result.dataType === 'str' && !Object.hasOwn(fields, 'value')) result.value = '';
  }
  if (type === 'set' && subtype === 'sprite' && !Object.hasOwn(fields, 'value')) {
    result.value = {
      state: '',
      layer: 0,
      position: [[null, null, null], []],
      scale: 1,
      rotate: 0,
      transform: { scale: 1 }
    }[result.property] ?? '';
  }
  if (type === 'characters' && subtype === 'edit_stats' && result.field === 'unknown') {
    if (!Object.hasOwn(fields, 'mode')) result.mode = 'enable';
    if (!Object.hasOwn(fields, 'value')) delete result.value;
  }
  if (type === 'characters' && subtype === 'moving') {
    if (['add', 'remove', 'replace'].includes(result.exec) && !Object.hasOwn(fields, 'property')) result.property = 'moveList';
    if (result.exec === 'set' && result.property === 'moveList' && !Object.hasOwn(fields, 'value')) result.value = [];
    if (result.exec === 'set' && result.property === 'moving' && !Object.hasOwn(fields, 'value')) result.value = false;
    if (['add', 'replace'].includes(result.exec) && result.property === 'moveList' && !Object.hasOwn(fields, 'value')) {
      result.value = { scene_id: '', entryId: '' };
    }
    if (['remove', 'replace'].includes(result.exec) && !Object.hasOwn(fields, 'index')) result.index = [0];
  }
  if (type === 'cms') {
    if (result.method === 'empty' && !Object.hasOwn(fields, 'value')) delete result.value;
    else if (!Object.hasOwn(fields, 'value')) {
      if (result.table === 'routers' && result.method === 'set') result.value = [];
      if (result.table === 'characters' && result.column === 'relationship' && result.method === 'set') result.value = [];
      if (result.table === 'characters' && result.column === 'met' && ['set', 'insert'].includes(result.method)) result.value = { id: '', count: 1 };
      if (result.table === 'characters' && result.column === 'met' && ['add', 'remove'].includes(result.method)) result.value = '';
    }
  }
  return result;
}

function validatePrimitive(value, expected, path, add) {
  if (value === undefined || isResolver(value)) return;
  const valid = {
    string: v => typeof v === 'string',
    number: v => typeof v === 'number' && Number.isFinite(v),
    integer: v => Number.isInteger(v) && Number.isFinite(v),
    boolean: v => typeof v === 'boolean',
    array: Array.isArray,
    object: isRecord,
    'non-negative-safe-integer': v => Number.isSafeInteger(v) && v >= 0,
    'number|string-resolver': v => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)))
  }[expected];
  if (valid && !valid(value)) add('EFF_FIELD_TYPE', `Trường phải có kiểu ${expected}.`, path);
}

function validateFallingConfig(config, path, add) {
  if (typeof config === 'boolean') return;
  if (!isRecord(config)) {
    add('EFF_FALLING_TYPE', 'falling phải là boolean hoặc object cấu hình.', path);
    return;
  }
  const numeric = {
    maxDuration: v => typeof v === 'number' && v > 0,
    fixedDt: v => typeof v === 'number' && v > 0,
    restLinearThreshold: v => typeof v === 'number' && v >= 0,
    restAngularThreshold: v => typeof v === 'number' && v >= 0,
    restDwell: v => typeof v === 'number' && v >= 0,
  };
  const allowed = new Set([
    'enable', 'maxDuration', 'maxTicks', 'fixedDt', 'restLinearThreshold',
    'restAngularThreshold', 'restDwell', 'stopWhenResting', 'environment',
    'world', 'terminalPolicy', 'sampleEveryTicks'
  ]);
  for (const key of Object.keys(config)) if (!allowed.has(key)) add('EFF_FALLING_FIELD', `falling không hỗ trợ trường '${key}'.`, joinPath(path, key));
  for (const key of ['enable', 'stopWhenResting']) {
    if (config[key] !== undefined && typeof config[key] !== 'boolean') add('EFF_FALLING_FIELD_TYPE', `${key} phải là boolean.`, joinPath(path, key));
  }
  for (const key of Object.keys(numeric)) {
    if (config[key] !== undefined && !numeric[key](config[key])) add('EFF_FALLING_FIELD_RANGE', `falling.${key} không hợp lệ.`, joinPath(path, key));
  }
  for (const key of ['maxTicks', 'sampleEveryTicks']) {
    if (config[key] !== undefined && (!Number.isSafeInteger(config[key]) || config[key] < 1)) add('EFF_FALLING_FIELD_RANGE', `${key} phải là số nguyên dương.`, joinPath(path, key));
  }
  if (config.terminalPolicy !== undefined && !['supported-and-resting', 'simulation-limit', 'manual'].includes(config.terminalPolicy)) {
    add('EFF_FALLING_TERMINAL_POLICY', 'terminalPolicy không hợp lệ.', joinPath(path, 'terminalPolicy'));
  }
  if (config.environment !== undefined) {
    if (!Array.isArray(config.environment)) add('EFF_FALLING_ENVIRONMENT', 'environment phải là array.', joinPath(path, 'environment'));
    else config.environment.forEach((item, index) => {
      const itemPath = joinPath(joinPath(path, 'environment'), index);
      if (!isRecord(item)) add('EFF_FALLING_ENVIRONMENT_ITEM', 'Environment collider phải là object.', itemPath);
      else {
        if (item.id !== undefined && typeof item.id !== 'string') add('EFF_FALLING_ENVIRONMENT_ID', 'id phải là string.', joinPath(itemPath, 'id'));
        if (item.shape !== undefined && !['plane', 'sphere', 'box'].includes(item.shape)) add('EFF_FALLING_SHAPE', 'shape không hợp lệ.', joinPath(itemPath, 'shape'));
        if (item.radius !== undefined && !(typeof item.radius === 'number' && item.radius > 0)) add('EFF_FALLING_RADIUS', 'radius phải lớn hơn 0.', joinPath(itemPath, 'radius'));
        if (item.offset !== undefined && (typeof item.offset !== 'number' || !Number.isFinite(item.offset))) add('EFF_FALLING_OFFSET', 'offset phải là số hữu hạn.', joinPath(itemPath, 'offset'));
        if (item.enabled !== undefined && typeof item.enabled !== 'boolean') add('EFF_FALLING_ENABLED', 'enabled phải là boolean.', joinPath(itemPath, 'enabled'));
        for (const key of ['position', 'normal', 'halfExtents']) {
          if (item[key] !== undefined && (!Array.isArray(item[key]) || item[key].length !== 3 || !item[key].every(Number.isFinite))) {
            add('EFF_FALLING_VEC3', `${key} phải là Vec3 gồm ba số hữu hạn.`, joinPath(itemPath, key));
          }
        }
      }
    });
  }
  if (config.world !== undefined) {
    if (!isRecord(config.world)) add('EFF_FALLING_WORLD', 'world phải là object.', joinPath(path, 'world'));
    else {
      if (config.world.dimension !== undefined && !['2D', '3D'].includes(config.world.dimension)) add('EFF_FALLING_WORLD_DIMENSION', 'dimension không hợp lệ.', joinPath(path, 'world.dimension'));
      if (config.world.plane !== undefined && !['XY', 'XZ', 'YZ'].includes(config.world.plane)) add('EFF_FALLING_WORLD_PLANE', 'plane không hợp lệ.', joinPath(path, 'world.plane'));
      if (config.world.planeOffset !== undefined && (typeof config.world.planeOffset !== 'number' || !Number.isFinite(config.world.planeOffset))) add('EFF_FALLING_WORLD_OFFSET', 'planeOffset phải là số hữu hạn.', joinPath(path, 'world.planeOffset'));
      if (config.world.velocityIterations !== undefined && (!Number.isSafeInteger(config.world.velocityIterations) || config.world.velocityIterations < 1)) add('EFF_FALLING_WORLD_ITERATIONS', 'velocityIterations phải là số nguyên dương.', joinPath(path, 'world.velocityIterations'));
      if (config.world.positionIterations !== undefined && (!Number.isSafeInteger(config.world.positionIterations) || config.world.positionIterations < 0)) add('EFF_FALLING_WORLD_ITERATIONS', 'positionIterations phải là số nguyên không âm.', joinPath(path, 'world.positionIterations'));
      if (config.world.gravity !== undefined && (!Array.isArray(config.world.gravity) || config.world.gravity.length !== 3 || !config.world.gravity.every(Number.isFinite))) {
        add('EFF_FALLING_VEC3', 'gravity phải là Vec3 gồm ba số hữu hạn.', joinPath(path, 'world.gravity'));
      }
    }
  }
}

function validateManageConfig(config, path, add, visitRunnable, templateStack = new Set()) {
  if (!isRecord(config)) {
    add('EFF_MANAGE_INLINE', 'manage_effect.inline phải là object cấu hình.', path);
    return;
  }
  const allowed = new Set([
    'space', 'in', 'subtype', 'target', 'index', 'content', 'moveEntryId'
  ]);
  for (const key of Object.keys(config)) {
    if (!allowed.has(key)) add('EFF_UNKNOWN_FIELD', `Trường manage_effect không được engine contract hỗ trợ: ${key}.`, joinPath(path, key));
  }
  for (const key of MANAGE_EFFECT_CONTRACT.required) {
    if (!Object.hasOwn(config, key)) add('EFF_FIELD_REQUIRED', `manage_effect.inline thiếu trường '${key}'.`, joinPath(path, key));
  }
  const enums = MANAGE_EFFECT_CONTRACT.enums;
  if (config.space !== undefined && !enums.space.includes(config.space)) {
    add('EFF_ENUM', `manage_effect.space không hợp lệ: ${String(config.space)}.`, joinPath(path, 'space'));
  }
  if (config.subtype !== undefined && !enums.subtype.includes(config.subtype)) {
    add('EFF_ENUM', `manage_effect.subtype không hợp lệ: ${String(config.subtype)}.`, joinPath(path, 'subtype'));
  }
  for (const key of ['space', 'in', 'subtype', 'target', 'moveEntryId']) {
    if (config[key] !== undefined && typeof config[key] !== 'string') {
      add('EFF_FIELD_TYPE', `manage_effect.${key} phải là string.`, joinPath(path, key));
    } else if (['space', 'in', 'subtype', 'target'].includes(key) && config[key] === '') {
      add('EFF_FIELD_EMPTY', `manage_effect.${key} không được để trống.`, joinPath(path, key));
    }
  }
  if (['locked', 'unlocked', 'remove_effect'].includes(config.subtype) && config.index === undefined) {
    add('EFF_FIELD_REQUIRED', `manage_effect subtype '${config.subtype}' yêu cầu index.`, joinPath(path, 'index'));
  }
  if (['locked', 'unlocked'].includes(config.subtype) &&
      (!Array.isArray(config.index) || config.index.length === 0)) {
    add('EFF_MANAGE_INDEX_ARRAY', `manage_effect subtype '${config.subtype}' yêu cầu index là array không rỗng.`, joinPath(path, 'index'));
  }
  if (config.index !== undefined && !isIndex(config.index)) {
    add('EFF_INDEX', 'index phải là số nguyên không âm hoặc array các số nguyên không âm.', joinPath(path, 'index'));
  }
  if (config.subtype === 'add_effect') {
    if (!isRecord(config.content) || !isNonEmptyString(config.content.type)) {
      add('EFF_MANAGE_CONTENT', 'add_effect yêu cầu content là một Runnable hợp lệ.', joinPath(path, 'content'));
    } else {
      visitRunnable(config.content, joinPath(path, 'content'), templateStack);
    }
  } else if (config.content !== undefined) {
    add('EFF_MANAGE_CONTENT_UNUSED', 'content chỉ được dùng với subtype=add_effect.', joinPath(path, 'content'), 'warning');
  }
  if (config.space === 'router' && config.in !== undefined &&
      !enums.router.includes(config.in)) add('EFF_MANAGE_HOOK', 'Hook không hợp lệ cho space=router.', joinPath(path, 'in'));
  if (config.space === 'item' && config.in !== undefined &&
      !enums.item.includes(config.in)) add('EFF_MANAGE_HOOK', 'Hook không hợp lệ cho space=item.', joinPath(path, 'in'));
  if (config.space === 'character_move') {
    if (!enums.character_move.includes(config.in)) add('EFF_MANAGE_HOOK', 'Hook không hợp lệ cho space=character_move.', joinPath(path, 'in'));
    if (!isNonEmptyString(config.moveEntryId) || !/^[A-Za-z0-9.-]+$/.test(config.moveEntryId)) {
      add('EFF_MOVE_ENTRY_ID', 'space=character_move yêu cầu moveEntryId theo pattern [A-Za-z0-9.-]+.', joinPath(path, 'moveEntryId'));
    }
  }
  if (config.space === 'chat' && typeof config.in === 'string') {
    const separator = config.in.indexOf(':');
    if (separator <= 0 || separator === config.in.length - 1) {
      add('EFF_MANAGE_CHAT_HOOK', 'space=chat yêu cầu in có dạng blockId:choiceId và cả hai ID không được rỗng.', joinPath(path, 'in'));
    }
  }
}

function validatePayload(payload, path, add, options = {}) {
  if (!isRecord(payload) || !isNonEmptyString(payload.type)) {
    add('EFF_PAYLOAD_SHAPE', 'Effect payload phải là object có type.', path);
    return;
  }
  if (payload.type === 'skip_all') {
    const allowed = options.wrapperContext ? new Set(['type', 'skip', 'req', 'hide']) : new Set(['type', 'hide']);
    if (payload.hide !== undefined && typeof payload.hide !== 'boolean') add('EFF_HIDE_TYPE', 'hide phải là boolean.', joinPath(path, 'hide'));
    if (payload.hide === true) add('EFF_HIDE_UNUSED', 'hide không có tác dụng với skip_all.', joinPath(path, 'hide'), 'warning');
    for (const key of Object.keys(payload)) {
      if (!allowed.has(key)) add('EFF_SKIP_ALL_FIELD', `skip_all payload không dùng trường '${key}'.`, joinPath(path, key), 'warning');
    }
    return;
  }
  if (!PAYLOAD_TYPES.has(payload.type)) {
    add('EFF_PAYLOAD_UNSUPPORTED', `Effect payload type không có handler đã đăng ký: ${payload.type}.`, joinPath(path, 'type'));
    return;
  }

  if (payload.type === 'manage_effect') {
    if (!Object.hasOwn(payload, 'inline')) add('EFF_FIELD_REQUIRED', 'manage_effect yêu cầu inline configuration.', joinPath(path, 'inline'));
    else validateManageConfig(payload.inline, joinPath(path, 'inline'), add, options.visitRunnable, options.templateStack);
    const allowed = options.wrapperContext ? ['type', 'inline', 'skip', 'req', 'hide'] : ['type', 'inline', 'hide'];
    if (payload.hide !== undefined && typeof payload.hide !== 'boolean') add('EFF_HIDE_TYPE', 'hide phải là boolean.', joinPath(path, 'hide'));
    if (payload.hide === true) add('EFF_HIDE_UNUSED', 'hide không có tác dụng với manage_effect.', joinPath(path, 'hide'), 'warning');
    for (const key of Object.keys(payload)) {
      if (!allowed.includes(key)) add('EFF_UNKNOWN_FIELD', `Trường không được hỗ trợ cho manage_effect payload: ${key}.`, joinPath(path, key));
    }
    return;
  }

  const byType = EFFECT_CONTRACTS[payload.type];
  let contract;
  if (payload.type === 'cms') contract = byType?.[payload.table];
  else if (payload.type === 'notify') contract = byType?.[payload.subtype || 'toast'];
  else if (payload.type === 'vfx') contract = byType?.['*'];
  else contract = byType?.[payload.subtype];

  if (!contract) {
    add(payload.type === 'cms' ? 'EFF_CMS_TABLE' : 'EFF_SUBTYPE_UNSUPPORTED',
      payload.type === 'cms'
        ? `CMS table không có handler: ${String(payload.table)}.`
        : `Subtype không có handler: ${payload.type}.${String(payload.subtype)}.`,
      joinPath(path, payload.type === 'cms' ? 'table' : 'subtype'));
    return;
  }

  const allowed = new Set([
    'type',
    ...(payload.type === 'cms' ? ['table'] : ['subtype']),
    ...(options.wrapperContext ? ['skip', 'req'] : []),
    'hide',
    ...contract.required, ...contract.optional
  ]);
  // Some engine handlers accept a common context key even when it is not a
  // semantic input to a particular subtype.
  if (payload.type === 'cms') allowed.add('id');
  if (payload.type === 'vfx') allowed.add('subtype');

  for (const key of Object.keys(payload)) {
    if (!allowed.has(key)) add('EFF_UNKNOWN_FIELD', `Trường '${key}' không được engine handler của ${payload.type}${payload.subtype ? '.' + payload.subtype : ''} tiêu thụ.`, joinPath(path, key));
  }
  for (const key of contract.required) {
    if (!Object.hasOwn(payload, key)) add('EFF_FIELD_REQUIRED', `${payload.type}${payload.subtype ? '.' + payload.subtype : ''} yêu cầu trường '${key}'.`, joinPath(path, key));
    else if (['target', 'property', 'source', 'id'].includes(key) && typeof payload[key] === 'string' && payload[key].trim() === '') {
      add('EFF_FIELD_EMPTY', `${payload.type}${payload.subtype ? '.' + payload.subtype : ''}.${key} không được để trống.`, joinPath(path, key));
    }
  }
  for (const [key, expected] of Object.entries(contract.types || {})) {
    if (payload[key] !== undefined) validatePrimitive(payload[key], expected, joinPath(path, key), add);
  }
  for (const [key, values] of Object.entries(contract.enums || {})) {
    if (payload[key] !== undefined && !values.includes(payload[key])) {
      add('EFF_ENUM', `${payload.type}.${key} không hợp lệ: ${String(payload[key])}.`, joinPath(path, key));
    }
  }
  if (payload.type === 'vfx' && !options.wrapperContext && payload.control === 'resume') {
    add('EFF_VFX_INLINE_CONTROL', 'vfx.control=resume được schema cho phép ở Runnable wrapper nhưng không được phép trong inline effect_details.', joinPath(path, 'control'));
  }

  const commonTypes = {
    target: 'string', source: 'string', property: 'string', id: 'string',
    text: 'string', title: 'string', category: 'string', dedupeKey: 'string',
    soundProfile: 'string', level: 'string', subtype: 'string', table: 'string',
    column: 'string', method: 'string', control: 'string', format: 'string',
    exec: 'string', dataType: 'string', operation: 'string', phase: 'string',
    field: 'string', mode: 'string', space: 'string', in: 'string',
    moveEntryId: 'string'
  };
  for (const [key, expected] of Object.entries(commonTypes)) {
    if (payload[key] !== undefined) validatePrimitive(payload[key], expected, joinPath(path, key), add);
  }
  for (const key of ['skip', 'hide', 'notify', 'motion', 'impact', 'impact_physic', 'loop', 'repeat']) {
    if (payload[key] !== undefined) validatePrimitive(payload[key], 'boolean', joinPath(path, key), add);
  }
  for (const key of ['duration', 'flicker', 'loopSecond', 'priority', 'durationMs']) {
    if (payload[key] !== undefined) validatePrimitive(payload[key], 'number', joinPath(path, key), add);
  }

  if (payload.priority !== undefined && (payload.priority < 0 || payload.priority > 10)) add('EFF_PRIORITY_RANGE', 'priority phải nằm trong khoảng 0..10.', joinPath(path, 'priority'));
  if (payload.duration !== undefined && payload.duration < 0) add('EFF_DURATION_RANGE', 'duration phải không âm.', joinPath(path, 'duration'));
  if (payload.durationMs !== undefined && (payload.durationMs < 0 || payload.durationMs > 30000)) add('EFF_DURATION_RANGE', 'durationMs phải nằm trong khoảng 0..30000.', joinPath(path, 'durationMs'));
  if (payload.category !== undefined && (payload.category.length < 1 || payload.category.length > 80)) add('EFF_CATEGORY_LENGTH', 'category phải có độ dài 1..80 ký tự.', joinPath(path, 'category'));
  if (payload.index !== undefined && !isIndex(payload.index)) {
    add('EFF_INDEX', 'index phải là số nguyên không âm hoặc array các số nguyên không âm.', joinPath(path, 'index'));
  }

  if (payload.hide === true && payload.type !== 'item') {
    add('EFF_HIDE_UNUSED', 'hide chỉ có tác dụng với các Effect thuộc type=item; handler này không đọc trường hide.', joinPath(path, 'hide'), 'warning');
  }

  if (payload.type === 'set') {
    if (payload.subtype === 'state') {
      const expected = { int: 'integer', bool: 'boolean', str: 'string' }[payload.dataType];
      if (expected) validatePrimitive(payload.value, expected, joinPath(path, 'value'), add);
      if (payload.dataType === 'int' && !['adjust', 'replace'].includes(payload.operation)) {
        add('EFF_SET_STATE_OPERATION', 'set/state với dataType=int yêu cầu operation=adjust hoặc replace.', joinPath(path, 'operation'));
      }
      if (['bool', 'str'].includes(payload.dataType) && Object.hasOwn(payload, 'operation')) {
        add('EFF_SET_STATE_OPERATION_FORBIDDEN', 'set/state với dataType=bool|str không được khai báo operation.', joinPath(path, 'operation'));
      }
    }
    if (payload.subtype === 'action_count') {
      validatePrimitive(payload.value, 'non-negative-safe-integer', joinPath(path, 'value'), add);
      if (Object.hasOwn(payload, 'mode')) add('EFF_SET_ACTION_COUNT_MODE', 'set/action_count không hỗ trợ mode.', joinPath(path, 'mode'));
    }
    if (payload.subtype === 'sprite') {
      const value = payload.value;
      if (payload.property === 'state') validatePrimitive(value, 'string', joinPath(path, 'value'), add);
      if (payload.property === 'layer' || payload.property === 'rotate') validatePrimitive(value, 'number', joinPath(path, 'value'), add);
      if (payload.property === 'scale' && (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)) {
        add('EFF_SPRITE_SCALE', 'set/sprite scale yêu cầu số hữu hạn lớn hơn 0.', joinPath(path, 'value'));
      }
      if (payload.property === 'transform') {
        if (!isRecord(value) || Object.keys(value).length === 0 || Object.keys(value).some(key => !['scale', 'rotate'].includes(key))) {
          add('EFF_SPRITE_TRANSFORM', 'set/sprite transform yêu cầu object không rỗng chỉ gồm scale và/hoặc rotate.', joinPath(path, 'value'));
        } else {
          if (value.scale !== undefined && (typeof value.scale !== 'number' || !Number.isFinite(value.scale) || value.scale <= 0)) add('EFF_SPRITE_TRANSFORM_SCALE', 'transform.scale phải là số hữu hạn lớn hơn 0.', joinPath(path, 'value.scale'));
          if (value.rotate !== undefined && (typeof value.rotate !== 'number' || !Number.isFinite(value.rotate))) add('EFF_SPRITE_TRANSFORM_ROTATE', 'transform.rotate phải là số hữu hạn.', joinPath(path, 'value.rotate'));
        }
      }
      if (payload.property === 'position' && !isResolver(value)) {
        const validLocation = Array.isArray(value?.[0]) && value[0].length <= 3 &&
          value[0].every(axis => axis === null || (typeof axis === 'number' && Number.isFinite(axis)));
        const transform = value?.[1];
        const validTransform = Array.isArray(transform) &&
          (transform.length === 0 || (transform.length === 3 &&
            (transform[0] === null || Number.isFinite(transform[0])) &&
            (transform[1] === null || (Number.isFinite(transform[1]) && transform[1] > 0)) &&
            (transform[2] === null || typeof transform[2] === 'string')));
        if (!Array.isArray(value) || value.length !== 2 || !validLocation || !validTransform) {
          add('EFF_SPRITE_POSITION', 'set/sprite position yêu cầu tuple [location Vec3?, transform [] hoặc [rotate, positive scale, origin]].', joinPath(path, 'value'));
        }
      }
      if (payload.property === 'position') {
        for (const key of ['motion', 'duration', 'easing', 'falling', 'impact', 'impact_physic']) {
          if (payload[key] === undefined) continue;
          if (key === 'falling') validateFallingConfig(payload[key], joinPath(path, key), add);
        }
      } else {
        for (const key of ['motion', 'duration', 'easing', 'falling', 'impact', 'impact_physic']) {
          if (Object.hasOwn(payload, key)) add('EFF_SPRITE_OVERRIDE_SCOPE', `${key} chỉ được dùng với set/sprite property=position.`, joinPath(path, key));
        }
      }
    }
  }

  if (payload.type === 'item' && payload.subtype === 'stats') {
    const exec = payload.exec || 'adjust';
    if (exec === 'add_stats' && payload.value !== undefined && !isResolver(payload.value) &&
        typeof payload.value !== 'string' && typeof payload.value !== 'number') {
      add('EFF_ITEM_STATS_ADD_VALUE', 'item.stats exec=add_stats nhận chuỗi current:max:label:color hoặc số.', joinPath(path, 'value'));
    }
    if (['adjust', 'set'].includes(exec) && payload.value !== undefined) validatePrimitive(payload.value, 'number|string-resolver', joinPath(path, 'value'), add);
    if (payload.field === 'max' && exec === 'full') {
      add('EFF_ITEM_STATS_COMBINATION', 'item.stats không hỗ trợ exec=full khi field=max.', joinPath(path, 'exec'));
    }
  }

  if (payload.type === 'characters') {
    if (payload.subtype === 'edit_stats') {
      const field = payload.field || 'current';
      if (field === 'unknown') {
        if (!['disable', 'enable'].includes(payload.mode)) add('EFF_CHARACTER_UNKNOWN_MODE', 'characters.edit_stats field=unknown yêu cầu mode=disable|enable.', joinPath(path, 'mode'));
        if (Object.hasOwn(payload, 'value')) add('EFF_CHARACTER_UNKNOWN_VALUE', 'field=unknown không sử dụng value.', joinPath(path, 'value'), 'warning');
      } else {
        if (payload.value === undefined) add('EFF_FIELD_REQUIRED', 'characters.edit_stats cần value khi field=current|max.', joinPath(path, 'value'));
        if (payload.value !== undefined) validatePrimitive(payload.value, 'number|string-resolver', joinPath(path, 'value'), add);
        if (payload.mode !== undefined && !['set', 'adjust', 'full'].includes(payload.mode)) add('EFF_CHARACTER_STATS_MODE', 'mode phải là set|adjust|full.', joinPath(path, 'mode'));
        if (field === 'max' && payload.mode === 'full') add('EFF_CHARACTER_STATS_COMBINATION', 'field=max không hỗ trợ mode=full.', joinPath(path, 'mode'));
      }
    }
    if (payload.subtype === 'mng_items' && payload.value !== undefined && typeof payload.value !== 'string' && !isResolver(payload.value)) add('EFF_CHARACTER_ITEM_VALUE', 'mng_items value phải là Item ID string.', joinPath(path, 'value'));
    if (payload.subtype === 'mng_stats') {
      if (payload.exec === 'add' && !Object.hasOwn(payload, 'property')) add('EFF_FIELD_REQUIRED', 'mng_stats exec=add yêu cầu property.', joinPath(path, 'property'));
      if (payload.value !== undefined && !isResolver(payload.value) &&
          !(typeof payload.value === 'string' || (payload.exec === 'add' && typeof payload.value === 'number' && Number.isFinite(payload.value)))) {
        add('EFF_CHARACTER_MNG_STATS_VALUE', 'mng_stats value phải là Stat ID hoặc, với exec=add, giá trị stat dạng số/chuỗi.', joinPath(path, 'value'));
      }
    }
    if (payload.subtype === 'moving') {
      if (['add', 'remove', 'replace'].includes(payload.exec) && payload.property !== 'moveList') {
        add('EFF_CHARACTER_MOVING_PROPERTY', 'exec add/remove/replace chỉ hỗ trợ property=moveList.', joinPath(path, 'property'));
      }
      if (['remove', 'replace'].includes(payload.exec) && payload.index === undefined) {
        add('EFF_FIELD_REQUIRED', `moving exec=${payload.exec} yêu cầu index.`, joinPath(path, 'index'));
      }
      if (payload.exec === 'set' && payload.property === 'move' &&
          typeof payload.value === 'string' &&
          !['random', 'list', 'list_reverse', 'list_loop_reverse', 'edge_bounce_first', 'edge_bounce_last', 'random_weight', 'random_count', 'follow_player', 'avoid_player'].includes(payload.value)) {
        add('EFF_CHARACTER_MOVE_MODE', 'Giá trị move không được MovingLogic hỗ trợ.', joinPath(path, 'value'));
      }
      if (payload.exec === 'set' && payload.property === 'moving') validatePrimitive(payload.value, 'boolean', joinPath(path, 'value'), add);
      if (payload.exec === 'set' && payload.property === 'moveList') {
        if (!Array.isArray(payload.value)) add('EFF_CHARACTER_MOVE_LIST', 'moving.set moveList yêu cầu value là array.', joinPath(path, 'value'));
        else {
          const ids = new Set();
          payload.value.forEach((entry, index) => {
            const entryPath = joinPath(joinPath(path, 'value'), index);
            if (!isRecord(entry) || !isNonEmptyString(entry.scene_id) || !isNonEmptyString(entry.entryId) ||
                !/^[A-Za-z0-9.-]+$/.test(entry.entryId) ||
                (entry.countVisited !== undefined && (!Number.isSafeInteger(entry.countVisited) || entry.countVisited < 0))) {
              add('EFF_CHARACTER_MOVE_ENTRY', 'Move entry cần scene_id, entryId hợp lệ và countVisited không âm nếu có.', entryPath);
            }
            if (entry?.entryId && ids.has(entry.entryId)) add('EFF_CHARACTER_MOVE_ENTRY_DUPLICATE', `entryId bị trùng: ${entry.entryId}.`, joinPath(entryPath, 'entryId'));
            if (entry?.entryId) ids.add(entry.entryId);
          });
        }
      }
      if (payload.exec === 'add' && (!isRecord(payload.value) ||
          !isNonEmptyString(payload.value.scene_id) || !isNonEmptyString(payload.value.entryId) ||
          !/^[A-Za-z0-9.-]+$/.test(payload.value.entryId))) {
        add('EFF_CHARACTER_MOVE_ENTRY', 'moving.add yêu cầu một Move entry object có scene_id và entryId hợp lệ.', joinPath(path, 'value'));
      }
      if (payload.exec === 'replace' && (!isRecord(payload.value) || !isNonEmptyString(payload.value.scene_id))) {
        add('EFF_CHARACTER_MOVE_ENTRY', 'moving.replace yêu cầu value là object có scene_id.', joinPath(path, 'value'));
      }
    }
  }

  if (payload.type === 'cms') {
    if (payload.id !== undefined && typeof payload.id !== 'string') add('EFF_FIELD_TYPE', 'cms.id phải là string.', joinPath(path, 'id'));
    if (payload.method !== 'empty' && payload.value === undefined) {
      add('EFF_FIELD_REQUIRED', 'CMS method khác empty yêu cầu value.', joinPath(path, 'value'));
    }
    if (payload.method !== 'empty' && payload.value !== undefined && !isResolver(payload.value)) {
      const value = payload.value;
      if (payload.table === 'routers') {
        if (payload.method === 'set' && (!Array.isArray(value) || !value.every(item => typeof item === 'string' && item.trim() !== ''))) add('EFF_CMS_VALUE', 'cms.routers.actions set yêu cầu array Action ID string không rỗng.', joinPath(path, 'value'));
        if (['add', 'remove', 'insert'].includes(payload.method) && (typeof value !== 'string' || value.trim() === '')) add('EFF_CMS_VALUE', `cms.routers.actions ${payload.method} yêu cầu Action ID string.`, joinPath(path, 'value'));
      } else if (payload.column === 'relationship') {
        const pair = item => Array.isArray(item) && item.length === 2 && item.every(part => typeof part === 'string');
        if (['add', 'insert'].includes(payload.method) && (!pair(value) || !value.every(part => part.trim() !== ''))) add('EFF_CMS_VALUE', `cms.characters.relationship ${payload.method} yêu cầu [tag, characterId] không rỗng.`, joinPath(path, 'value'));
        if (payload.method === 'remove' && !(typeof value === 'string' && value.trim() !== '') && !pair(value)) add('EFF_CMS_VALUE', 'cms.characters.relationship remove yêu cầu tag hoặc [tag, characterId].', joinPath(path, 'value'));
        if (payload.method === 'set' && (!Array.isArray(value) || !value.every(pair))) add('EFF_CMS_VALUE', 'cms.characters.relationship set yêu cầu array các cặp [tag, characterId].', joinPath(path, 'value'));
      } else if (payload.column === 'met') {
        if (['add', 'remove'].includes(payload.method) && (typeof value !== 'string' || value.trim() === '')) add('EFF_CMS_VALUE', `cms.characters.met ${payload.method} yêu cầu Character ID string không rỗng.`, joinPath(path, 'value'));
        if (['set', 'insert'].includes(payload.method) &&
            !((typeof value === 'string' && value.trim() !== '') || (isRecord(value) && typeof value.id === 'string' && value.id.trim() !== '' &&
              (value.count === undefined || Number.isFinite(Number.parseInt(String(value.count), 10)))))) {
          add('EFF_CMS_VALUE', 'cms.characters.met set/insert yêu cầu ID hoặc object {id, count?}.', joinPath(path, 'value'));
        }
        if (payload.method === 'insert' && Array.isArray(payload.index)) add('EFF_CMS_MET_INDEX', 'cms.characters.met insert chỉ nhận một index số nguyên, không nhận array.', joinPath(path, 'index'));
      }
    }
    if (payload.method === 'empty' && Object.hasOwn(payload, 'value')) {
      add('EFF_CMS_EMPTY_VALUE', 'method=empty không cần value.', joinPath(path, 'value'), 'warning');
    }
  }

  if (payload.type === 'timer' && !['pause', 'resume'].includes(payload.control)) {
    add('EFF_TIMER_CONTROL', 'timer.control chỉ nhận pause hoặc resume.', joinPath(path, 'control'));
  }
}

export function validateRunnableList(list, options = {}) {
  const diagnostics = [];
  const path = options.path || '$';
  const templates = options.templates || {};
  const add = (code, message, at, severity = 'error') => diagnostics.push(
    diagnostic({ code, message, path: at, severity, source: 'effect' })
  );

  const validateReq = (req, reqPath) => {
    if (!options.validateRequirement) {
      add('EFF_REQ_VALIDATOR_MISSING', 'Không có Requirement Validator để kiểm tra runnable.req.', reqPath, 'warning');
      return;
    }
    const result = options.validateRequirement(req, { path: reqPath });
    diagnostics.push(...(result.diagnostics || []));
  };

  const visitList = (items, listPath, templateStack = new Set()) => {
    if (!Array.isArray(items)) {
      add('EFF_LIST_TYPE', 'Danh sách Runnable phải là array.', listPath);
      return;
    }
    if (items.length === 0) add('EFF_LIST_EMPTY', 'Danh sách Runnable rỗng không khớp schema minItems=1.', listPath, 'warning');
    items.forEach((item, index) => visitRunnable(item, joinPath(listPath, index), templateStack));
  };

  const visitPayloadWithContext = (payload, payloadPath, wrapperContext = false, templateStack = new Set()) => validatePayload(payload, payloadPath, add, {
    wrapperContext,
    templateStack,
    visitRunnable: (runnable, runnablePath, stack) => visitRunnable(runnable, runnablePath, stack)
  });

  const visitRunnable = (runnable, runnablePath, templateStack = new Set()) => {
    if (!isRecord(runnable)) {
      add('EFF_RUNNABLE_TYPE', 'Runnable phải là object.', runnablePath);
      return;
    }
    if (!isNonEmptyString(runnable.type) || !RUNNABLE_TYPES.has(runnable.type)) {
      add('EFF_TYPE_UNSUPPORTED', `Runnable type không được engine dispatch đăng ký: ${String(runnable.type)}.`, joinPath(runnablePath, 'type'));
      return;
    }
    const allowed = new Set([
      ...EFFECT_COMMON_WRAPPER_FIELDS,
      ...(EFFECT_WRAPPER_FIELDS[runnable.type] || ['type', 'skip', 'req'])
    ]);
    for (const key of Object.keys(runnable)) {
      if (!allowed.has(key)) add('EFF_UNKNOWN_FIELD', `Trường '${key}' không được wrapper/handler ${runnable.type} hỗ trợ.`, joinPath(runnablePath, key));
    }
    if (runnable.skip !== undefined && typeof runnable.skip !== 'boolean') {
      add('EFF_SKIP_TYPE', 'skip phải là boolean.', joinPath(runnablePath, 'skip'));
    }
    if (runnable.hide !== undefined && typeof runnable.hide !== 'boolean') {
      add('EFF_HIDE_TYPE', 'hide phải là boolean.', joinPath(runnablePath, 'hide'));
    }
    if (runnable.hide === true && runnable.type !== 'item') {
      add('EFF_HIDE_UNUSED', 'hide chỉ có tác dụng với các Effect thuộc type=item; handler này không đọc trường hide.', joinPath(runnablePath, 'hide'), 'warning');
    }
    if (Object.hasOwn(runnable, 'req')) validateReq(runnable.req, joinPath(runnablePath, 'req'));

    if (runnable.type === 'skip_all') return;

    if (runnable.type === 'effect') {
      if (runnable.ref !== undefined) {
        if (!isNonEmptyString(runnable.ref)) {
          add('EFF_TEMPLATE_REF_EMPTY', 'effect.ref phải là chuỗi không rỗng.', joinPath(runnablePath, 'ref'));
        } else if (!Object.hasOwn(templates, runnable.ref)) {
          add('EFF_TEMPLATE_NOT_FOUND', `Không tìm thấy templates.effects.${runnable.ref}.`, joinPath(runnablePath, 'ref'));
        } else if (templateStack.has(runnable.ref)) {
          add('EFF_TEMPLATE_CYCLE', `Phát hiện vòng lặp effect template tại '${runnable.ref}'.`, joinPath(runnablePath, 'ref'));
        } else {
          const next = new Set(templateStack);
          next.add(runnable.ref);
          const content = templates[runnable.ref];
          visitList(content, `templates.effects.${runnable.ref}`, next);
        }
      }
      if (runnable.inline !== undefined) {
        if (Array.isArray(runnable.inline)) {
          if (runnable.inline.length === 0) add('EFF_INLINE_EMPTY', 'effect.inline array phải có ít nhất một Runnable theo schema.', joinPath(runnablePath, 'inline'));
          visitList(runnable.inline, joinPath(runnablePath, 'inline'), templateStack);
        } else visitPayloadWithContext(runnable.inline, joinPath(runnablePath, 'inline'), false, templateStack);
      }
      if (runnable.ref === undefined && runnable.inline === undefined) {
        add('EFF_EFFECT_CONTENT_REQUIRED', 'Runnable type=effect cần ref hoặc inline.', runnablePath);
      }
      return;
    }

    if (runnable.type === 'manage_effect') {
      if (!Object.hasOwn(runnable, 'inline')) add('EFF_FIELD_REQUIRED', 'manage_effect yêu cầu inline configuration.', joinPath(runnablePath, 'inline'));
      else validateManageConfig(runnable.inline, joinPath(runnablePath, 'inline'), add, visitRunnable, templateStack);
      return;
    }

    visitPayloadWithContext(runnable, runnablePath, true, templateStack);
  };

  visitList(list, path);
  return validationResult(diagnostics);
}

import { diagnostic, validationResult } from './diagnostics.js';
import { isRecord, isNonEmptyString, joinPath } from './json.js';
import {
  EFFECT_RUNNABLE_TYPES,
  EFFECT_PAYLOAD_TYPES
} from './registry.js';
import {
  EFFECT_CONTRACTS,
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
      mng_stats: { target: '', exec: 'add', property: '', value: 0 },
      mng_items: { target: '', exec: 'transfer', source: '', value: '' },
      moving: { target: '', exec: 'set', property: 'move', value: 'random' }
    },
    cms: {
      characters: { id: '', column: 'relationship', method: 'add', value: '' },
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
  return { ...base, ...fields };
}

function validatePrimitive(value, expected, path, add) {
  if (value === undefined || isResolver(value)) return;
  const valid = {
    string: v => typeof v === 'string',
    number: v => typeof v === 'number' && Number.isFinite(v),
    integer: v => Number.isSafeInteger(v),
    boolean: v => typeof v === 'boolean',
    array: Array.isArray,
    object: isRecord,
    'non-negative-safe-integer': v => Number.isSafeInteger(v) && v >= 0,
    'number|string-resolver': v => typeof v === 'number' && Number.isFinite(v)
  }[expected];
  if (valid && !valid(value)) add('EFF_FIELD_TYPE', `Trường phải có kiểu ${expected}.`, path);
}

function validateManageConfig(config, path, add, visitRunnable) {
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
      visitRunnable(config.content, joinPath(path, 'content'), new Set());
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
  if (config.space === 'chat' && typeof config.in === 'string' && !config.in.includes(':')) {
    add('EFF_MANAGE_CHAT_HOOK', 'space=chat yêu cầu in có dạng blockId:choiceId.', joinPath(path, 'in'));
  }
}

function validatePayload(payload, path, add, options = {}) {
  if (!isRecord(payload) || !isNonEmptyString(payload.type)) {
    add('EFF_PAYLOAD_SHAPE', 'Effect payload phải là object có type.', path);
    return;
  }
  if (payload.type === 'skip_all') {
    const allowed = options.wrapperContext ? new Set(['type', 'skip', 'req']) : new Set(['type']);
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
    else validateManageConfig(payload.inline, joinPath(path, 'inline'), add, options.visitRunnable);
    const allowed = options.wrapperContext ? ['type', 'inline', 'skip', 'req'] : ['type', 'inline'];
    for (const key of Object.keys(payload)) {
      if (!allowed.includes(key)) add('EFF_UNKNOWN_FIELD', `Trường không được hỗ trợ cho manage_effect payload: ${key}.`, joinPath(path, key));
    }
    return;
  }

  const byType = EFFECT_CONTRACTS[payload.type];
  let contract;
  if (payload.type === 'cms') contract = byType?.[payload.table];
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
    ...(options.wrapperContext ? ['skip', 'req', 'hide'] : []),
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
  for (const [key, values] of Object.entries(contract.enums || {})) {
    if (payload[key] !== undefined && !values.includes(payload[key])) {
      add('EFF_ENUM', `${payload.type}.${key} không hợp lệ: ${String(payload[key])}.`, joinPath(path, key));
    }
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
  if (payload.index !== undefined && !isIndex(payload.index)) {
    add('EFF_INDEX', 'index phải là số nguyên không âm hoặc array các số nguyên không âm.', joinPath(path, 'index'));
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
      if (payload.property === 'position') {
        for (const key of ['motion', 'duration', 'easing', 'falling', 'impact', 'impact_physic']) {
          if (payload[key] === undefined) continue;
          if (key === 'falling' && typeof payload[key] !== 'boolean' && !isRecord(payload[key])) {
            add('EFF_FALLING_TYPE', 'falling phải là boolean hoặc object cấu hình.', joinPath(path, key));
          }
        }
      } else {
        for (const key of ['motion', 'duration', 'easing', 'falling', 'impact', 'impact_physic']) {
          if (Object.hasOwn(payload, key)) add('EFF_SPRITE_OVERRIDE_SCOPE', `${key} chỉ được dùng với set/sprite property=position.`, joinPath(path, key));
        }
      }
    }
  }

  if (payload.type === 'item' && payload.subtype === 'stats') {
    if (payload.field === 'max' && (payload.exec || 'adjust') === 'full') {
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
        if (payload.mode !== undefined && !['set', 'adjust', 'full'].includes(payload.mode)) add('EFF_CHARACTER_STATS_MODE', 'mode phải là set|adjust|full.', joinPath(path, 'mode'));
        if (field === 'max' && payload.mode === 'full') add('EFF_CHARACTER_STATS_COMBINATION', 'field=max không hỗ trợ mode=full.', joinPath(path, 'mode'));
      }
    }
    if (payload.subtype === 'mng_stats' && payload.exec === 'add' &&
        (!Object.hasOwn(payload, 'property') || !Object.hasOwn(payload, 'value'))) {
      add('EFF_CHARACTER_MNG_STATS_ADD', 'mng_stats exec=add yêu cầu property và value.', path);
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
      if (payload.property === 'moveList' && payload.exec === 'set' && !Array.isArray(payload.value)) {
        add('EFF_CHARACTER_MOVE_LIST', 'moving.set moveList yêu cầu value là array.', joinPath(path, 'value'));
      }
    }
  }

  if (payload.type === 'cms') {
    if (payload.id !== undefined && typeof payload.id !== 'string') add('EFF_FIELD_TYPE', 'cms.id phải là string.', joinPath(path, 'id'));
    if (payload.method !== 'empty' && payload.value === undefined) {
      add('EFF_FIELD_REQUIRED', 'CMS method khác empty yêu cầu value.', joinPath(path, 'value'));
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

  const visitPayloadWithContext = (payload, payloadPath, wrapperContext = false) => validatePayload(payload, payloadPath, add, {
    wrapperContext,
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
    const allowed = new Set(EFFECT_WRAPPER_FIELDS[runnable.type] || ['type', 'skip', 'req']);
    for (const key of Object.keys(runnable)) {
      if (!allowed.has(key)) add('EFF_UNKNOWN_FIELD', `Trường '${key}' không được wrapper/handler ${runnable.type} hỗ trợ.`, joinPath(runnablePath, key));
    }
    if (runnable.skip !== undefined && typeof runnable.skip !== 'boolean') {
      add('EFF_SKIP_TYPE', 'skip phải là boolean.', joinPath(runnablePath, 'skip'));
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
          if (Array.isArray(content)) visitList(content, `templates.effects.${runnable.ref}`, next);
          else visitPayloadWithContext(content, `templates.effects.${runnable.ref}`);
        }
      }
      if (runnable.inline !== undefined) {
        if (Array.isArray(runnable.inline)) {
          if (runnable.inline.length === 0) add('EFF_INLINE_EMPTY', 'effect.inline array phải có ít nhất một Runnable theo schema.', joinPath(runnablePath, 'inline'));
          visitList(runnable.inline, joinPath(runnablePath, 'inline'), templateStack);
        } else visitPayloadWithContext(runnable.inline, joinPath(runnablePath, 'inline'));
      }
      if (runnable.ref === undefined && runnable.inline === undefined) {
        add('EFF_EFFECT_CONTENT_REQUIRED', 'Runnable type=effect cần ref hoặc inline.', runnablePath);
      }
      return;
    }

    if (runnable.type === 'manage_effect') {
      if (!Object.hasOwn(runnable, 'inline')) add('EFF_FIELD_REQUIRED', 'manage_effect yêu cầu inline configuration.', joinPath(runnablePath, 'inline'));
      else validateManageConfig(runnable.inline, joinPath(runnablePath, 'inline'), add, visitRunnable);
      return;
    }

    visitPayloadWithContext(runnable, runnablePath, true);
  };

  visitList(list, path);
  return validationResult(diagnostics);
}

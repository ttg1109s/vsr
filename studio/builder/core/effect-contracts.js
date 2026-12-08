/**
 * Authoring contracts derived from both scenario.schema.json and the engine
 * dispatch/strategy implementations. "required" is the runtime-required
 * authoring surface; "schemaRequired" records stricter schema requirements
 * where the two disagree. Fields are intentionally subtype-specific.
 *
 * Engine sources reviewed:
 * Effect.js, effect/Strategies.js, SetEffects.js, Item.js, Character.js,
 * Cms.js, Management.js, Stats.js, Scene.js, Action.js and
 * effect/strategies/{Logic,Notifications}.js.
 */

const f = (required = [], optional = [], enums = {}, types = {}) => ({
  required, optional, enums, types
});

export const EFFECT_CONTRACTS = Object.freeze({
  item: Object.freeze({
    stats: f(['target', 'property', 'value'], ['exec', 'field', 'notify', 'hide'], {
      exec: ['add_stats', 'remove_stats', 'adjust', 'set', 'full'],
      field: ['current', 'max']
    }),
    add: f(['target'], ['notify', 'hide']),
    remove: f(['target'], ['notify', 'hide']),
    hand_off: f(['target'], ['notify', 'hide']),
    hand_on: f(['target'], ['notify', 'hide']),
    usage: f(['target', 'value'], ['notify', 'hide'], {}, { value: 'number|string-resolver' })
  }),
  set: Object.freeze({
    state: f(['target', 'value', 'dataType'], ['operation'], {
      dataType: ['int', 'bool', 'str'], operation: ['adjust', 'replace']
    }),
    scene: f(['target', 'property', 'value']),
    router: f(['property', 'value'], ['target']),
    automation: f(['target', 'property', 'value']),
    action: f(['target', 'property', 'value']),
    character: f(['target', 'property', 'value']),
    action_count: f(['target', 'phase', 'value'], [], {
      phase: ['normal', 'pass', 'fail', 'pwFailed']
    }, { value: 'non-negative-safe-integer' }),
    sprite: f(['target', 'property', 'value'], [
      'motion', 'duration', 'easing', 'falling', 'impact', 'impact_physic'
    ], {
      property: ['state', 'layer', 'position', 'scale', 'rotate', 'transform'],
      easing: ['linear', 'ease_in', 'ease_out', 'ease_in_out', 'sin_in', 'sin_out', 'sin_in_out', 'step']
    })
  }),
  goto: Object.freeze({
    scene: f(['target']),
    router: f(['target']),
    chat: f(['target']),
    end: f(['target']),
    in_faker: f(['target']),
    out_faker: f([])
  }),
  characters: Object.freeze({
    edit_stats: f(['target', 'property'], ['value', 'field', 'mode', 'notify'], {
      field: ['current', 'max', 'unknown'],
      mode: ['set', 'adjust', 'full', 'disable', 'enable']
    }),
    mng_stats: f(['target', 'exec', 'value'], ['source', 'property', 'notify'], {
      exec: ['swap', 'copy_to', 'cut_to', 'delete', 'add']
    }),
    mng_items: f(['target', 'exec', 'source', 'value'], [], {
      exec: ['transfer']
    }),
    moving: f(['target', 'exec', 'property', 'value'], ['index'], {
      exec: ['set', 'add', 'remove', 'replace'],
      property: ['move', 'moving', 'moveList']
    })
  }),
  cms: Object.freeze({
    characters: f(['id', 'column', 'method'], ['value', 'index'], {
      column: ['relationship', 'met'],
      method: ['add', 'remove', 'insert', 'empty', 'set']
    }),
    routers: f(['id', 'column', 'method'], ['value', 'index'], {
      column: ['actions'],
      method: ['add', 'remove', 'insert', 'empty', 'set']
    })
  }),
  notify: Object.freeze({
    default: f(['text'], ['title', 'level', 'category', 'dedupeKey', 'priority', 'durationMs', 'soundProfile'], {
      level: ['info', 'success', 'warning', 'danger', 'special'],
      soundProfile: ['default', 'soft', 'success', 'warning', 'critical', 'special']
    }),
    toast: f(['text'], ['title', 'level', 'category', 'dedupeKey', 'priority', 'durationMs', 'soundProfile'], {
      level: ['info', 'success', 'warning', 'danger', 'special'],
      soundProfile: ['default', 'soft', 'success', 'warning', 'critical', 'special']
    }),
    modal: f(['text'], ['title', 'level', 'category', 'dedupeKey', 'priority', 'durationMs', 'soundProfile'], {
      level: ['info', 'success', 'warning', 'danger', 'special'],
      soundProfile: ['default', 'soft', 'success', 'warning', 'critical', 'special']
    })
  }),
  vfx: Object.freeze({
    // Presentation adapter owns the supported subtype set. The engine passes
    // subtype and these keys to presentation.vfx.exec without a local enum.
    '*': f(['subtype'], [
      'target', 'value', 'duration', 'property', 'id', 'format', 'flicker',
      'loop', 'loopSecond', 'control', 'repeat'
    ], {
      format: ['photo', 'video', 'sound'],
      control: ['start', 'stop', 'repeat', 'play', 'pause', 'resume']
    })
  }),
  timer: Object.freeze({
    router: f(['target', 'control'], [], { control: ['pause', 'resume'] }),
    cooldown: f(['target', 'control'], [], { control: ['pause', 'resume'] })
  })
});

export const EFFECT_COMMON_WRAPPER_FIELDS = Object.freeze([
  'type', 'skip', 'req', 'hide'
]);

export const EFFECT_WRAPPER_FIELDS = Object.freeze({
  effect: Object.freeze(['type', 'ref', 'inline', 'skip', 'req']),
  skip_all: Object.freeze(['type', 'skip', 'req']),
  manage_effect: Object.freeze(['type', 'inline', 'skip', 'req']),
  item: Object.freeze(['type', 'subtype', 'target', 'property', 'value', 'exec', 'field', 'notify', 'hide', 'skip', 'req']),
  set: Object.freeze(['type', 'subtype', 'target', 'property', 'value', 'dataType', 'operation', 'phase', 'motion', 'duration', 'easing', 'falling', 'impact', 'impact_physic', 'skip', 'req']),
  goto: Object.freeze(['type', 'subtype', 'target', 'skip', 'req']),
  characters: Object.freeze(['type', 'subtype', 'target', 'source', 'property', 'value', 'mode', 'field', 'exec', 'index', 'notify', 'skip', 'req']),
  cms: Object.freeze(['type', 'table', 'id', 'column', 'method', 'value', 'index', 'skip', 'req']),
  notify: Object.freeze(['type', 'subtype', 'text', 'title', 'level', 'category', 'dedupeKey', 'priority', 'durationMs', 'soundProfile', 'skip', 'req']),
  vfx: Object.freeze(['type', 'subtype', 'target', 'value', 'duration', 'property', 'id', 'format', 'flicker', 'loop', 'loopSecond', 'control', 'repeat', 'skip', 'req']),
  timer: Object.freeze(['type', 'subtype', 'target', 'control', 'skip', 'req'])
});

export const MANAGE_EFFECT_CONTRACT = Object.freeze({
  required: ['space', 'in', 'subtype', 'target'],
  optional: ['index', 'content', 'moveEntryId'],
  enums: {
    space: ['router', 'character', 'action', 'chat', 'item', 'character_move'],
    subtype: ['locked', 'unlocked', 'add_effect', 'remove_effect'],
    router: ['enter', 'leave', 'still', 't_start', 't_end'],
    item: ['use', 'equip', 'unequip'],
    character_move: ['enter', 'leave', 'still']
  }
});

export const EFFECT_RUNTIME_NOTES = Object.freeze({
  set: {
    state: 'dataType=int cần operation=adjust|replace; bool/str cấm operation.',
    router: 'target có thể bỏ trống; runtime dùng router đang active.',
    action_count: 'mode không được hỗ trợ; value phải là số nguyên an toàn không âm.',
    sprite: 'motion/duration/easing/falling/impact/impact_physic chỉ là override khi property=position.'
  },
  characters: {
    edit_stats: 'field mặc định current; mode mặc định adjust. field=unknown cần mode=enable|disable và không dùng value.',
    mng_stats: 'source có thể bỏ trống; runtime mặc định source là entry character cho một số thao tác.',
    moving: 'add/remove/replace chỉ áp dụng property=moveList; remove/replace cần index.'
  },
  item: {
    stats: 'field mặc định current; exec mặc định adjust; field=max không kết hợp exec=full.',
    add: 'target là item ID; handler gọi applyAddEffect.',
    remove: 'chạy hook unequip nếu item đang được trang bị.',
    hand_on: 'chạy hook equip khi trang bị thành công.',
    hand_off: 'chạy hook unequip khi tháo trang bị.'
  },
  cms: {
    characters: 'column relationship|met; routers: column actions. value phụ thuộc method/table/column.',
    routers: 'value phải là Action ID hoặc danh sách Action ID hợp lệ theo method.'
  },
  vfx: {
    '*': 'Subtype được chuyển tiếp tới presentation.vfx.exec; tập subtype do presentation adapter quyết định.'
  }
});

/** Resolve the concrete contract selected by a wrapper's dispatch keys. */
export function getEffectContract(type, subtype) {
  const family = EFFECT_CONTRACTS[type];
  if (!family) return null;
  if (type === 'cms') return family[subtype] || null; // subtype argument is the CMS table
  if (type === 'vfx') return family['*'];
  return family[subtype] || null;
}

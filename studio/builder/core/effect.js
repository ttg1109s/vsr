import { diagnostic, validationResult } from './diagnostics.js';
import { isRecord, isNonEmptyString, joinPath } from './json.js';
import {
  EFFECT_RUNNABLE_TYPES,
  EFFECT_PAYLOAD_TYPES,
  EFFECT_CAPABILITIES
} from './registry.js';

const RUNNABLE_TYPES = new Set(EFFECT_RUNNABLE_TYPES);
const PAYLOAD_TYPES = new Set(EFFECT_PAYLOAD_TYPES);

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

export function validateRunnableList(list, options = {}) {
  const diagnostics = [];
  const path = options.path || '$';
  const templates = options.templates || {};

  const add = (code, message, at, severity = 'error') => {
    diagnostics.push(diagnostic({ code, message, path: at, severity, source: 'effect' }));
  };

  const visitList = (items, listPath, templateStack = new Set()) => {
    if (!Array.isArray(items)) {
      add('EFF_LIST_TYPE', 'Danh sách Runnable phải là array.', listPath);
      return;
    }
    items.forEach((item, index) => visitRunnable(item, joinPath(listPath, index), templateStack));
  };

  const visitRunnable = (runnable, runnablePath, templateStack) => {
    if (!isRecord(runnable)) {
      add('EFF_RUNNABLE_TYPE', 'Runnable phải là object.', runnablePath);
      return;
    }
    if (!isNonEmptyString(runnable.type) || !RUNNABLE_TYPES.has(runnable.type)) {
      add('EFF_TYPE_UNSUPPORTED', `Runnable type không được runtime đăng ký: ${String(runnable.type)}.`, joinPath(runnablePath, 'type'));
      return;
    }
    if (runnable.skip !== undefined && typeof runnable.skip !== 'boolean') {
      add('EFF_SKIP_TYPE', 'skip phải là boolean.', joinPath(runnablePath, 'skip'));
    }
    if (Object.hasOwn(runnable, 'req') && options.validateRequirement) {
      const result = options.validateRequirement(runnable.req, { path: joinPath(runnablePath, 'req') });
      diagnostics.push(...result.diagnostics);
    }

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
          else visitPayload(content, `templates.effects.${runnable.ref}`);
        }
      }
      if (runnable.inline !== undefined) {
        if (Array.isArray(runnable.inline)) visitList(runnable.inline, joinPath(runnablePath, 'inline'), templateStack);
        else visitPayload(runnable.inline, joinPath(runnablePath, 'inline'));
      }
      if (runnable.ref === undefined && runnable.inline === undefined) {
        add('EFF_EFFECT_CONTENT_REQUIRED', 'Runnable type effect cần ref hoặc inline.', runnablePath);
      }
      return;
    }

    visitPayload(runnable, runnablePath);
  };

  const visitPayload = (payload, payloadPath) => {
    if (!isRecord(payload) || !isNonEmptyString(payload.type)) {
      add('EFF_PAYLOAD_SHAPE', 'Effect payload phải là object có type.', payloadPath);
      return;
    }
    // EffectSystem explicitly permits skip_all as an inline effect payload.
    if (payload.type === 'skip_all') return;
    if (!PAYLOAD_TYPES.has(payload.type)) {
      add('EFF_PAYLOAD_UNSUPPORTED', `Effect payload type không có handler: ${payload.type}.`, joinPath(payloadPath, 'type'));
      return;
    }
    if (payload.type === 'set') {
      const subtypes = EFFECT_CAPABILITIES.set;
      if (!subtypes.includes(payload.subtype)) {
        add('EFF_SET_SUBTYPE', `set subtype không hợp lệ hoặc chưa đăng ký: ${String(payload.subtype)}.`, joinPath(payloadPath, 'subtype'));
      }
    }
    if (payload.type === 'timer' && !EFFECT_CAPABILITIES.timer.includes(payload.subtype)) {
      add('EFF_TIMER_SUBTYPE', `timer subtype không hợp lệ: ${String(payload.subtype)}.`, joinPath(payloadPath, 'subtype'));
    }
    if (payload.type === 'notify' && payload.subtype !== undefined && !EFFECT_CAPABILITIES.notify.includes(payload.subtype)) {
      add('EFF_NOTIFY_SUBTYPE', `notify subtype không hợp lệ: ${String(payload.subtype)}.`, joinPath(payloadPath, 'subtype'));
    }
    if (payload.type === 'vfx' && payload.subtype !== undefined && !EFFECT_CAPABILITIES.vfx.includes(payload.subtype)) {
      add('EFF_VFX_SUBTYPE', `vfx subtype không hợp lệ: ${String(payload.subtype)}.`, joinPath(payloadPath, 'subtype'));
    }
  };

  visitList(list, path);
  return validationResult(diagnostics);
}

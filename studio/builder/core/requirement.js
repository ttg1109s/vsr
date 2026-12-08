import { diagnostic, validationResult } from './diagnostics.js';
import { isRecord, isNonEmptyString, joinPath } from './json.js';
import {
  REQUIREMENT_CAPABILITIES,
  REQUIREMENT_LOGIC,
  REQUIREMENT_OPERATORS,
  ACTION_COUNT_PHASES
} from './registry.js';

const CHECK_TYPES = new Set(Object.keys(REQUIREMENT_CAPABILITIES));

/**
 * Requirement node contract from scenario.schema.json:
 * - single check: { type, op, value, ... }
 * - expression: { logic, check: RequirementNode[] }
 * - template reference: { ref }
 */
export function createRequirementCheck(type = 'state', fields = {}) {
  return { type, op: '==', value: '', ...fields };
}

export function createRequirementGroup(logic = 'AND', check = []) {
  return { logic, check };
}

export function createRequirementReference(ref) {
  return { ref };
}

export function isRequirementCheck(node) {
  return isRecord(node) && typeof node.type === 'string';
}

export function isRequirementGroup(node) {
  return isRecord(node) && Array.isArray(node.check) && Object.hasOwn(node, 'logic');
}

export function isRequirementReference(node) {
  return isRecord(node) && isNonEmptyString(node.ref) && Object.keys(node).length === 1;
}

export function validateRequirementNode(node, options = {}) {
  const diagnostics = [];
  const path = options.path || '$';
  const templates = options.templates || {};

  const add = (code, message, at = path, severity = 'error', details) => {
    diagnostics.push(diagnostic({ code, message, path: at, severity, source: 'requirement', details }));
  };

  const visit = (current, currentPath, ancestors = new Set()) => {
    if (!isRecord(current)) {
      add('REQ_NODE_TYPE', 'Requirement node phải là object.', currentPath);
      return;
    }

    if (isRequirementReference(current)) {
      if (!Object.hasOwn(templates, current.ref)) {
        add('REQ_TEMPLATE_NOT_FOUND', `Không tìm thấy templates.requirements.${current.ref}.`, currentPath);
      } else if (ancestors.has(current.ref)) {
        add('REQ_TEMPLATE_CYCLE', `Phát hiện vòng lặp template requirement tại '${current.ref}'.`, currentPath);
      } else {
        const next = new Set(ancestors);
        next.add(current.ref);
        visit(templates[current.ref], `templates.requirements.${current.ref}`, next);
      }
      return;
    }

    if (isRequirementGroup(current)) {
      if (!REQUIREMENT_LOGIC.includes(current.logic)) {
        add('REQ_LOGIC_UNSUPPORTED', `Logic không hợp lệ: ${String(current.logic)}.`, joinPath(currentPath, 'logic'));
      }
      if (current.check.length === 0) {
        add('REQ_GROUP_EMPTY', 'Nhóm Requirement phải có ít nhất một node.', joinPath(currentPath, 'check'));
      }
      if ((current.logic === 'NOT' || current.logic === null) && current.check.length !== 1) {
        add('REQ_ARITY', `Logic ${String(current.logic)} chỉ được có đúng một node con.`, joinPath(currentPath, 'check'));
      }
      current.check.forEach((child, index) => visit(child, joinPath(joinPath(currentPath, 'check'), index), ancestors));
      for (const key of Object.keys(current)) {
        if (!['logic', 'check'].includes(key)) add('REQ_UNKNOWN_FIELD', `Trường không được hỗ trợ trong expression: ${key}.`, joinPath(currentPath, key), 'warning');
      }
      return;
    }

    if (!isRequirementCheck(current)) {
      add('REQ_NODE_SHAPE', 'Node phải là check, expression hoặc template reference.', currentPath);
      return;
    }

    if (!CHECK_TYPES.has(current.type)) {
      add('REQ_TYPE_UNSUPPORTED', `Requirement type chưa có runtime handler đã đăng ký: ${current.type}.`, joinPath(currentPath, 'type'));
      return;
    }

    for (const required of ['op', 'value']) {
      if (!Object.hasOwn(current, required)) add('REQ_FIELD_REQUIRED', `Thiếu trường bắt buộc '${required}'.`, joinPath(currentPath, required));
    }
    if (current.op !== undefined && !REQUIREMENT_OPERATORS.includes(current.op)) {
      add('REQ_OPERATOR_UNSUPPORTED', `Toán tử không hợp lệ: ${String(current.op)}.`, joinPath(currentPath, 'op'));
    }

    const subtypes = REQUIREMENT_CAPABILITIES[current.type];
    if (subtypes.length && !subtypes.includes(current.subtype)) {
      add('REQ_SUBTYPE_UNSUPPORTED', `Subtype '${String(current.subtype)}' không có trong runtime capability registry của type '${current.type}'.`, joinPath(currentPath, 'subtype'));
    }

    const needs = {
      stats: ['subtype', 'target', 'property'],
      set: ['subtype', 'target', 'property'],
      item: current.subtype === 'usage' ? ['subtype', 'target'] : ['subtype'],
      relationship: ['target', 'character'],
      action_count: ['target', 'phase'],
      sprite: ['subtype', 'target', 'field'],
      impact: ['target']
    };
    for (const field of needs[current.type] || []) {
      if (!Object.hasOwn(current, field)) add('REQ_FIELD_REQUIRED', `Thiếu trường '${field}' cho type '${current.type}'.`, joinPath(currentPath, field));
    }

    if (current.type === 'action_count' && current.phase !== undefined && !ACTION_COUNT_PHASES.includes(current.phase)) {
      add('REQ_PHASE_UNSUPPORTED', `Action count phase không hợp lệ: ${current.phase}.`, joinPath(currentPath, 'phase'));
    }
    if (current.type === 'stats' && current.field !== undefined && !['current', 'max'].includes(current.field)) {
      add('REQ_STATS_FIELD', 'stats.field chỉ nhận current hoặc max.', joinPath(currentPath, 'field'));
    }
    if (current.type === 'item' && current.subtype === 'inventory' && !['has', '!has'].includes(current.op)) {
      add('REQ_ITEM_INVENTORY_OPERATOR', 'item.inventory chỉ hỗ trợ has hoặc !has.', joinPath(currentPath, 'op'));
    }
    if (current.type === 'item' && current.subtype === 'usage' && !['==', '!=', '>', '>=', '<', '<='].includes(current.op)) {
      add('REQ_ITEM_USAGE_OPERATOR', 'item.usage yêu cầu toán tử so sánh số.', joinPath(currentPath, 'op'));
    }
  };

  visit(node, path);
  return validationResult(diagnostics);
}

import { diagnostic, validationResult } from './diagnostics.js';
import { isRecord, isNonEmptyString, joinPath } from './json.js';
import {
  REQUIREMENT_CAPABILITIES,
  REQUIREMENT_LOGIC,
  REQUIREMENT_OPERATORS,
  ACTION_COUNT_PHASES
} from './registry.js';

const CHECK_TYPES = new Set(Object.keys(REQUIREMENT_CAPABILITIES));
const RESOLVER = /^\$[A-Za-z_][A-Za-z0-9_]*\(/;
const isResolver = value => typeof value === 'string' && RESOLVER.test(value);

const CHECK_FIELDS = Object.freeze({
  item: ['type', 'subtype', 'op', 'value', 'target', 'broken', 'field'],
  state: ['type', 'op', 'value', 'property'],
  stats: ['type', 'subtype', 'op', 'value', 'target', 'property', 'field'],
  set: ['type', 'subtype', 'op', 'value', 'target', 'property'],
  relationship: ['type', 'op', 'value', 'target', 'character'],
  action_count: ['type', 'op', 'value', 'target', 'phase'],
  sprite: ['type', 'subtype', 'op', 'value', 'target', 'property', 'field'],
  impact: ['type', 'op', 'value', 'target', 'property']
});

export function createRequirementCheck(type = 'state', fields = {}) {
  const defaults = {
    item: { subtype: 'inventory', op: 'has', value: '' },
    state: { op: '==', property: '', value: '' },
    stats: { subtype: 'characters', target: '', property: '', field: 'current', op: '==', value: 0 },
    set: { subtype: 'scene', target: '', property: '', op: '==', value: '' },
    relationship: { target: '', character: '', op: 'has', value: '' },
    action_count: { target: '', phase: 'normal', op: '==', value: 0 },
    sprite: { subtype: 'sprite', target: '', property: 'position', field: 'x', op: '==', value: 0 },
    impact: { target: '', property: 'target', op: '==', value: '' }
  };
  return { type, ...(defaults[type] || { op: '==', value: '' }), ...fields };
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

function checkString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function checkValueType(value, type, path, add) {
  if (value === undefined || isResolver(value)) return;
  const valid = {
    string: v => typeof v === 'string',
    number: v => typeof v === 'number' && Number.isFinite(v),
    boolean: v => typeof v === 'boolean',
    integer: v => Number.isSafeInteger(v) && v >= 0,
    stringArray: v => Array.isArray(v) && v.every(item => typeof item === 'string')
  }[type];
  if (valid && !valid(value)) add('REQ_VALUE_TYPE', `value phải có kiểu ${type}.`, path);
}

export function validateRequirementNode(node, options = {}) {
  const diagnostics = [];
  const path = options.path || '$';
  const templates = options.templates || {};
  const add = (code, message, at = path, severity = 'error', details) => {
    diagnostics.push(diagnostic({ code, message, path: at, severity, source: 'requirement', details }));
  };

  const visitCheck = (check, checkPath) => {
    if (!isRecord(check)) {
      add('REQ_CHECK_TYPE', 'Requirement check phải là object.', checkPath);
      return;
    }
    if (!isNonEmptyString(check.type) || !CHECK_TYPES.has(check.type)) {
      add('REQ_TYPE_UNSUPPORTED', `Requirement type không có CheckTypeHandler: ${String(check.type)}.`, joinPath(checkPath, 'type'));
      return;
    }
    const allowed = new Set(CHECK_FIELDS[check.type]);
    for (const key of Object.keys(check)) {
      if (!allowed.has(key)) add('REQ_UNKNOWN_FIELD', `Trường '${key}' không thuộc contract của Requirement type '${check.type}'.`, joinPath(checkPath, key));
    }
    for (const key of ['op', 'value']) {
      if (!Object.hasOwn(check, key)) add('REQ_FIELD_REQUIRED', `Thiếu trường bắt buộc '${key}'.`, joinPath(checkPath, key));
    }
    if (check.op !== undefined && !REQUIREMENT_OPERATORS.includes(check.op)) {
      add('REQ_OPERATOR_UNSUPPORTED', `Toán tử không hợp lệ: ${String(check.op)}.`, joinPath(checkPath, 'op'));
    }
    if (check.target !== undefined && !checkString(check.target)) {
      add('REQ_TARGET', 'target phải là chuỗi ID không rỗng hoặc resolver expression.', joinPath(checkPath, 'target'));
    }
    if (check.property !== undefined && !checkString(check.property)) {
      add('REQ_PROPERTY', 'property phải là chuỗi không rỗng.', joinPath(checkPath, 'property'));
    }

    switch (check.type) {
      case 'item': {
        if (!['inventory', 'hand', 'usage'].includes(check.subtype)) {
          add('REQ_SUBTYPE_UNSUPPORTED', `item subtype không hợp lệ: ${String(check.subtype)}.`, joinPath(checkPath, 'subtype'));
          break;
        }
        if (check.subtype === 'usage' && !checkString(check.target)) {
          add('REQ_FIELD_REQUIRED', 'item.usage yêu cầu target là Item ID.', joinPath(checkPath, 'target'));
        }
        if (check.subtype === 'inventory' && !['has', '!has'].includes(check.op)) {
          add('REQ_ITEM_OPERATOR', 'item.inventory chỉ hỗ trợ has hoặc !has.', joinPath(checkPath, 'op'));
        }
        if (check.subtype === 'inventory') checkValueType(check.value, 'string', joinPath(checkPath, 'value'), add);
        if (check.subtype === 'usage') {
          if (!['==', '!=', '>', '>=', '<', '<='].includes(check.op)) add('REQ_ITEM_OPERATOR', 'item.usage yêu cầu toán tử so sánh số.', joinPath(checkPath, 'op'));
          checkValueType(check.value, 'number', joinPath(checkPath, 'value'), add);
        }
        if (check.subtype === 'hand') {
          if (!['has', '!has', '=='].includes(check.op)) {
            add('REQ_ITEM_OPERATOR', 'item.hand chỉ cung cấp phép kiểm tra chứa/không chứa item hoặc so sánh danh sách có thứ tự (has, !has, ==).', joinPath(checkPath, 'op'));
          }
          if (check.op === '==') checkValueType(check.value, 'stringArray', joinPath(checkPath, 'value'), add);
          else if (['has', '!has'].includes(check.op)) checkValueType(check.value, 'string', joinPath(checkPath, 'value'), add);
        }
        if (check.broken !== undefined && typeof check.broken !== 'boolean') add('REQ_BROKEN_TYPE', 'broken phải là boolean.', joinPath(checkPath, 'broken'));
        if (check.field !== undefined) add('REQ_ITEM_HAND_FIELD_UNUSED', 'field không được ItemStrategies đọc trong Requirement; schema có khai báo field cho một nhánh hand nhưng runtime không sử dụng.', joinPath(checkPath, 'field'), 'warning');
        if (check.subtype === 'usage' && check.broken !== undefined) add('REQ_ITEM_BROKEN_UNUSED', 'broken không được ItemStrategies.usage đọc.', joinPath(checkPath, 'broken'), 'warning');
        break;
      }
      case 'state': {
        if (!checkString(check.property)) add('REQ_FIELD_REQUIRED', 'state yêu cầu property là Global State ID.', joinPath(checkPath, 'property'));
        break;
      }
      case 'stats': {
        if (!['characters', 'item'].includes(check.subtype)) add('REQ_SUBTYPE_UNSUPPORTED', `stats subtype không hợp lệ: ${String(check.subtype)}.`, joinPath(checkPath, 'subtype'));
        for (const key of ['target', 'property', 'field']) {
          if (!Object.hasOwn(check, key)) add('REQ_FIELD_REQUIRED', `stats yêu cầu '${key}' theo LogicSystem.checkSingle.`, joinPath(checkPath, key));
        }
        if (check.field !== undefined && !['current', 'max'].includes(check.field)) add('REQ_STATS_FIELD', 'stats.field chỉ nhận current hoặc max.', joinPath(checkPath, 'field'));
        if (!['==', '!=', '>', '>=', '<', '<='].includes(check.op)) add('REQ_STATS_OPERATOR', 'stats chỉ hỗ trợ toán tử so sánh số.', joinPath(checkPath, 'op'));
        checkValueType(check.value, 'number', joinPath(checkPath, 'value'), add);
        break;
      }
      case 'set': {
        const subtypes = ['scene', 'router', 'action', 'characters', 'chat', 'chat_choice', 'automation'];
        if (!subtypes.includes(check.subtype)) add('REQ_SUBTYPE_UNSUPPORTED', `set subtype không hợp lệ: ${String(check.subtype)}.`, joinPath(checkPath, 'subtype'));
        for (const key of ['target', 'property']) {
          if (!Object.hasOwn(check, key)) add('REQ_FIELD_REQUIRED', `set yêu cầu '${key}'.`, joinPath(checkPath, key));
        }
        break;
      }
      case 'relationship': {
        for (const key of ['target', 'character']) {
          if (!checkString(check[key])) add('REQ_FIELD_REQUIRED', `relationship yêu cầu '${key}' là Character ID.`, joinPath(checkPath, key));
        }
        if (!['has', '!has'].includes(check.op)) add('REQ_RELATIONSHIP_OPERATOR', 'relationship chỉ hỗ trợ has hoặc !has.', joinPath(checkPath, 'op'));
        checkValueType(check.value, 'string', joinPath(checkPath, 'value'), add);
        break;
      }
      case 'action_count': {
        if (!checkString(check.target)) add('REQ_FIELD_REQUIRED', 'action_count yêu cầu target là Action ID.', joinPath(checkPath, 'target'));
        if (!ACTION_COUNT_PHASES.includes(check.phase)) add('REQ_PHASE_UNSUPPORTED', `Action count phase không hợp lệ: ${String(check.phase)}.`, joinPath(checkPath, 'phase'));
        if (!['==', '!=', '>', '>=', '<', '<='].includes(check.op)) add('REQ_ACTION_COUNT_OPERATOR', 'action_count yêu cầu toán tử so sánh số.', joinPath(checkPath, 'op'));
        checkValueType(check.value, 'integer', joinPath(checkPath, 'value'), add);
        break;
      }
      case 'sprite': {
        if (check.subtype !== 'sprite') add('REQ_SPRITE_SUBTYPE', 'sprite Requirement yêu cầu subtype=sprite.', joinPath(checkPath, 'subtype'));
        if (!checkString(check.target)) add('REQ_FIELD_REQUIRED', 'sprite yêu cầu target là Sprite ID.', joinPath(checkPath, 'target'));
        if (!['state', 'layer', 'position'].includes(check.property)) add('REQ_SPRITE_PROPERTY', 'sprite.property chỉ nhận state, layer hoặc position theo CheckTypeHandler.', joinPath(checkPath, 'property'));
        if (check.property === 'position') {
          if (!['==', '!=', '>', '>=', '<', '<='].includes(check.op)) add('REQ_SPRITE_NUMERIC_OPERATOR', 'sprite.position chỉ hỗ trợ toán tử so sánh số.', joinPath(checkPath, 'op'));
          if (!['x', 'y', 'z', 'r', 's'].includes(check.field)) add('REQ_SPRITE_FIELD', 'sprite.position yêu cầu field=x|y|z|r|s.', joinPath(checkPath, 'field'));
          checkValueType(check.value, 'number', joinPath(checkPath, 'value'), add);
        } else if (check.property === 'state') {
          if (Object.hasOwn(check, 'field')) add('REQ_SPRITE_FIELD_UNUSED', 'sprite.state không được có field.', joinPath(checkPath, 'field'));
          if (!['==', '!='].includes(check.op)) add('REQ_SPRITE_STATE_OPERATOR', 'sprite.state chỉ hỗ trợ == hoặc !=.', joinPath(checkPath, 'op'));
          checkValueType(check.value, 'string', joinPath(checkPath, 'value'), add);
        } else if (check.property === 'layer') {
          if (!['==', '!=', '>', '>=', '<', '<='].includes(check.op)) add('REQ_SPRITE_NUMERIC_OPERATOR', 'sprite.layer chỉ hỗ trợ toán tử so sánh số.', joinPath(checkPath, 'op'));
          if (Object.hasOwn(check, 'field')) add('REQ_SPRITE_FIELD_UNUSED', 'sprite.layer không được có field.', joinPath(checkPath, 'field'));
          checkValueType(check.value, 'number', joinPath(checkPath, 'value'), add);
        }
        break;
      }
      case 'impact': {
        if (!checkString(check.target)) add('REQ_FIELD_REQUIRED', 'impact yêu cầu target là Sprite ID.', joinPath(checkPath, 'target'));
        if (!['target', 'physics'].includes(check.property)) add('REQ_IMPACT_PROPERTY', 'impact.property chỉ nhận target hoặc physics.', joinPath(checkPath, 'property'));
        if (check.property === 'target') checkValueType(check.value, 'string', joinPath(checkPath, 'value'), add);
        if (check.property === 'physics') checkValueType(check.value, 'boolean', joinPath(checkPath, 'value'), add);
        if (['target', 'physics'].includes(check.property) && !['==', '!='].includes(check.op)) add('REQ_IMPACT_OPERATOR', 'impact chỉ hỗ trợ == hoặc !=.', joinPath(checkPath, 'op'));
        break;
      }
    }
  };

  const visit = (current, currentPath, ancestors = new Set(), allowCheck = false) => {
    if (!isRecord(current)) {
      add('REQ_NODE_TYPE', 'Requirement node phải là object.', currentPath);
      return;
    }

    if (Object.hasOwn(current, 'ref')) {
      if (!isNonEmptyString(current.ref)) {
        add('REQ_TEMPLATE_REF_EMPTY', 'Requirement ref phải là chuỗi không rỗng.', joinPath(currentPath, 'ref'));
      }
      for (const key of Object.keys(current)) {
        if (key !== 'ref') add('REQ_REFERENCE_FIELD', `Template reference không hỗ trợ trường '${key}'.`, joinPath(currentPath, key));
      }
      if (isNonEmptyString(current.ref)) {
        if (!Object.hasOwn(templates, current.ref)) {
          add('REQ_TEMPLATE_NOT_FOUND', `Không tìm thấy templates.requirements.${current.ref}.`, currentPath);
        } else if (ancestors.has(current.ref)) {
          add('REQ_TEMPLATE_CYCLE', `Phát hiện vòng lặp template requirement tại '${current.ref}'.`, currentPath);
        } else {
          const next = new Set(ancestors);
          next.add(current.ref);
          visit(templates[current.ref], `templates.requirements.${current.ref}`, next, false);
        }
      }
      return;
    }

    if (isRequirementGroup(current)) {
      for (const key of Object.keys(current)) {
        if (!['logic', 'check'].includes(key)) add('REQ_UNKNOWN_FIELD', `Expression không hỗ trợ trường '${key}'.`, joinPath(currentPath, key));
      }
      if (!REQUIREMENT_LOGIC.includes(current.logic)) add('REQ_LOGIC_UNSUPPORTED', `Logic không hợp lệ: ${String(current.logic)}.`, joinPath(currentPath, 'logic'));
      if (current.check.length === 0) add('REQ_GROUP_EMPTY', 'Requirement group phải có ít nhất một node.', joinPath(currentPath, 'check'));
      if ((current.logic === 'NOT' || current.logic === null) && current.check.length !== 1) {
        add('REQ_ARITY', `Logic ${String(current.logic)} chỉ được có đúng một node con.`, joinPath(currentPath, 'check'));
      }
      current.check.forEach((child, index) => visit(child, joinPath(joinPath(currentPath, 'check'), index), ancestors, true));
      return;
    }

    if (isRequirementCheck(current)) {
      if (!allowCheck) {
        add('REQ_ROOT_MUST_BE_EXPRESSION', 'Requirement gốc phải là expression {logic, check} hoặc template reference; check đơn chỉ hợp lệ bên trong check[].', currentPath);
        return;
      }
      visitCheck(current, currentPath);
      return;
    }

    add('REQ_NODE_SHAPE', 'Node phải là check, expression hoặc template reference.', currentPath);
  };

  visit(node, path, new Set(), false);
  return validationResult(diagnostics);
}

/** JSON-safe helpers. These deliberately do not coerce values. */

export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function cloneJson(value) {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) {
    throw new TypeError('Value is not JSON-serializable.');
  }
  return JSON.parse(serialized);
}

export function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

export function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function joinPath(base, segment) {
  if (typeof segment === 'number') return `${base}[${segment}]`;
  const safe = /^[A-Za-z_$][A-Za-z0-9_$-]*$/.test(String(segment));
  return safe ? `${base}.${segment}` : `${base}[${JSON.stringify(String(segment))}]`;
}

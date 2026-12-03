/*
 * Canonical JSON for hashing: object keys sorted, no whitespace, integers only, printable ASCII.
 * The output equals Python's `json.dumps(payload, sort_keys=True, separators=(",", ":"))` for the
 * same payload, so the ROS side can recompute a world hash byte for byte.
 */

export type CanonicalValue =
  null | boolean | number | string | CanonicalValue[] | { [key: string]: CanonicalValue };

const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;

function str(s: string, path: string): string {
  if (!PRINTABLE_ASCII.test(s)) {
    throw new Error(`canonicalJson: non-printable or non-ASCII text at ${path}`);
  }
  return JSON.stringify(s);
}

function encode(value: unknown, path: string): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isSafeInteger(value)) {
        throw new Error(
          `canonicalJson: ${value} at ${path} is not an integer (convert to mm first)`,
        );
      }
      return Object.is(value, -0) ? '0' : String(value);
    case 'string':
      return str(value, path);
    case 'object': {
      if (Array.isArray(value)) {
        return `[${value.map((v, i) => encode(v, `${path}[${i}]`)).join(',')}]`;
      }
      const proto = Object.getPrototypeOf(value) as unknown;
      if (proto !== Object.prototype && proto !== null) {
        throw new Error(`canonicalJson: ${path} is not a plain object`);
      }
      const record = value as Record<string, unknown>;
      const keys = Object.keys(record).sort();
      return `{${keys
        .map((k) => `${str(k, path)}:${encode(record[k], `${path}.${k}`)}`)
        .join(',')}}`;
    }
    default:
      throw new Error(`canonicalJson: ${typeof value} at ${path} cannot be encoded`);
  }
}

export function canonicalJson(value: unknown): string {
  return encode(value, '$');
}

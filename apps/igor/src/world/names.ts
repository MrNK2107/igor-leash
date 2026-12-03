/* Human names and the stable ids derived from them. */

/** Stable element id: lowercase ASCII letters and digits in `-`-separated groups. */
export const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function isId(s: string): boolean {
  return ID_PATTERN.test(s);
}

/** "Rack C-east" -> "rack-c-east", "Dock door 3" -> "dock-door-3". */
export function toId(name: string): string {
  const id = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!isId(id)) throw new Error(`toId: "${name}" has no usable id`);
  return id;
}

/** Aisle letter for a 0-based index: 0 -> "A", 25 -> "Z", 26 -> "AA". */
export function aisleLetter(index: number): string {
  if (!Number.isInteger(index) || index < 0) throw new Error(`aisleLetter: bad index ${index}`);
  let n = index;
  let s = '';
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

export const aisleName = (letter: string): string => `Aisle ${letter}`;
export const dockName = (n: number): string => `Dock door ${n}`;
export const chargerName = (n: number): string => `Charger ${n}`;
export const stagingName = (n: number): string => `Staging lane ${n}`;

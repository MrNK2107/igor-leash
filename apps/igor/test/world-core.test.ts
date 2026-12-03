import { describe, expect, it } from 'vitest';
import { canonicalJson } from '../src/world/canonical';
import { cellsRect, rect, rectCells, sideRect } from '../src/world/geom';
import { fnv1a32, fnv1a64 } from '../src/world/hash';
import { aisleLetter, isId, toId } from '../src/world/names';
import { createRng } from '../src/world/rng';

const draw = (n: number, next: () => number) => Array.from({ length: n }, next);

describe('rng', () => {
  it('gives the same sequence for the same seed and a different one for another seed', () => {
    const a = createRng(42);
    const b = createRng(42);
    expect(draw(50, a.next)).toEqual(draw(50, b.next));
    expect(draw(10, createRng(42).next)).not.toEqual(draw(10, createRng(43).next));
  });

  it('draws floats in [0, 1) and integers inside their inclusive range', () => {
    const r = createRng(1);
    for (let i = 0; i < 2000; i++) {
      const f = r.next();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      const n = r.int(-3, 4);
      expect(Number.isInteger(n) && n >= -3 && n <= 4).toBe(true);
    }
    const seen = new Set(draw(500, () => r.int(1, 3)));
    expect([...seen].sort()).toEqual([1, 2, 3]);
  });

  it('forks independently of how much the parent has drawn', () => {
    const fresh = createRng(7).fork('racking');
    const used = createRng(7);
    draw(37, used.next);
    expect(draw(20, used.fork('racking').next)).toEqual(draw(20, fresh.next));
  });

  it('gives different streams per label and per seed, and forking does not move the parent', () => {
    const r = createRng(7);
    expect(draw(5, r.fork('a').next)).not.toEqual(draw(5, r.fork('b').next));
    expect(draw(5, createRng(8).fork('a').next)).not.toEqual(draw(5, createRng(7).fork('a').next));
    const parent = createRng(9);
    parent.fork('x');
    expect(parent.next()).toBe(createRng(9).next());
    expect(draw(5, r.fork('a').fork('b').next)).not.toEqual(draw(5, r.fork('b').next));
  });

  it('shuffles into a permutation and refuses empty picks and bad seeds', () => {
    const r = createRng(3);
    const items = [1, 2, 3, 4, 5, 6, 7];
    const out = r.shuffle(items);
    expect([...out].sort()).toEqual(items);
    expect(items).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(() => r.pick([])).toThrow();
    expect(() => createRng(Number.NaN)).toThrow();
  });
});

describe('canonicalJson', () => {
  it('sorts keys at every depth and writes no whitespace', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 0, y: 1 }], c: 'x' } })).toBe(
      '{"a":{"c":"x","d":[3,{"y":1,"z":0}]},"b":1}',
    );
  });

  it('matches the fixed fixture string (same as Python json.dumps sort_keys, compact separators)', () => {
    const fixture = {
      map: 'fulfilment',
      w: 70,
      h: 50,
      blocked: [0, 1, 71],
      v: 1,
      ok: true,
      none: null,
      'z-key': -5,
      q: 'say "hi" \\ bye',
    };
    expect(canonicalJson(fixture)).toBe(
      '{"blocked":[0,1,71],"h":50,"map":"fulfilment","none":null,"ok":true,"q":"say \\"hi\\" \\\\ bye","v":1,"w":70,"z-key":-5}',
    );
  });

  it('rejects floats, non-finite numbers and values JSON cannot carry', () => {
    expect(() => canonicalJson({ x: 1.5 })).toThrow(/not an integer/);
    expect(() => canonicalJson([0.1])).toThrow(/not an integer/);
    expect(() => canonicalJson(Number.NaN)).toThrow();
    expect(() => canonicalJson(Number.POSITIVE_INFINITY)).toThrow();
    expect(() => canonicalJson({ x: undefined })).toThrow();
    expect(() => canonicalJson({ f: () => 1 })).toThrow();
    expect(() => canonicalJson(new Map())).toThrow(/plain object/);
  });

  it('rejects text outside printable ASCII, in values and keys', () => {
    expect(() => canonicalJson('café')).toThrow(/ASCII/);
    expect(() => canonicalJson('line\nbreak')).toThrow(/ASCII/);
    expect(() => canonicalJson({ ключ: 1 })).toThrow(/ASCII/);
    expect(canonicalJson(-0)).toBe('0');
  });
});

describe('FNV-1a', () => {
  it('64-bit known vectors', () => {
    expect(fnv1a64('')).toBe('cbf29ce484222325');
    expect(fnv1a64('a')).toBe('af63dc4c8601ec8c');
    expect(fnv1a64('foobar')).toBe('85944171f73967e8');
  });

  it('32-bit known vectors', () => {
    expect(fnv1a32('')).toBe(0x811c9dc5);
    expect(fnv1a32('a')).toBe(0xe40c292c);
    expect(fnv1a32('foobar')).toBe(0xbf9cf968);
  });

  it('always prints 16 lowercase hex characters', () => {
    for (const s of ['x', 'hello world', '{"a":1}', 'é'])
      expect(fnv1a64(s)).toMatch(/^[0-9a-f]{16}$/);
    expect(fnv1a64('a')).not.toBe(fnv1a64('b'));
  });
});

describe('rectCells (a cell is claimed when overlapped by more than 1 cm)', () => {
  const r = (x0: number, z0: number, x1: number, z1: number) => rectCells(rect(x0, z0, x1, z1));

  it('maps a cell-aligned rectangle to exactly its cells', () => {
    expect(r(3, 4, 4, 5)).toEqual([{ x: 3, y: 4 }]);
    expect(rectCells(cellsRect(2, 1, 3, 2))).toEqual([
      { x: 2, y: 1 },
      { x: 3, y: 1 },
      { x: 2, y: 2 },
      { x: 3, y: 2 },
    ]);
  });

  it('ignores an overlap of exactly 1 cm and claims one just above it', () => {
    expect(r(3, 4, 4.01, 5)).toEqual([{ x: 3, y: 4 }]);
    expect(r(3, 4, 4.011, 5)).toEqual([
      { x: 3, y: 4 },
      { x: 4, y: 4 },
    ]);
    expect(r(2.99, 4, 4, 5)).toEqual([{ x: 3, y: 4 }]);
    expect(r(2.98, 4, 4, 5)).toEqual([
      { x: 2, y: 4 },
      { x: 3, y: 4 },
    ]);
    expect(r(3, 3.99, 4, 5)).toEqual([{ x: 3, y: 4 }]);
  });

  it('claims the cell under a small footprint, and nothing for a sliver of 1 cm or less', () => {
    expect(r(3.3, 4.3, 3.7, 4.7)).toEqual([{ x: 3, y: 4 }]);
    expect(r(7.8, 9.8, 8.2, 10.2)).toEqual([
      { x: 7, y: 9 },
      { x: 8, y: 9 },
      { x: 7, y: 10 },
      { x: 8, y: 10 },
    ]);
    expect(r(5, 5, 5.01, 6)).toEqual([]);
  });

  it('handles negative coordinates (not clipped to any grid)', () => {
    expect(r(-1.5, 0, -0.5, 1)).toEqual([
      { x: -2, y: 0 },
      { x: -1, y: 0 },
    ]);
  });

  it('refuses empty rectangles', () => {
    expect(() => rect(1, 1, 1, 2)).toThrow();
    expect(() => rect(2, 1, 1, 2)).toThrow();
  });

  it('places wall-side rectangles on the right wall', () => {
    expect(sideRect('E', 15, 18, 0, 3, 70, 50)).toEqual({ x0: 67, z0: 15, x1: 70, z1: 18 });
    expect(sideRect('N', 2, 4, 0, 1, 70, 50)).toEqual({ x0: 2, z0: 0, x1: 4, z1: 1 });
    expect(sideRect('S', 2, 4, 0, 1, 70, 50)).toEqual({ x0: 2, z0: 49, x1: 4, z1: 50 });
    expect(sideRect('W', 2, 4, 0, 1, 70, 50)).toEqual({ x0: 0, z0: 2, x1: 1, z1: 4 });
  });
});

describe('names', () => {
  it('derives kebab-case ids from human names', () => {
    expect(toId('Rack C-east')).toBe('rack-c-east');
    expect(toId('Dock door 3')).toBe('dock-door-3');
    expect(toId('  Break room  entrance ')).toBe('break-room-entrance');
    expect(() => toId('---')).toThrow();
    expect(isId('aisle-c')).toBe(true);
    expect(isId('Aisle-C')).toBe(false);
    expect(isId('a--b')).toBe(false);
  });

  it('letters aisles A..Z then AA', () => {
    expect([0, 1, 7, 25, 26, 27].map(aisleLetter)).toEqual(['A', 'B', 'H', 'Z', 'AA', 'AB']);
    expect(() => aisleLetter(-1)).toThrow();
  });
});

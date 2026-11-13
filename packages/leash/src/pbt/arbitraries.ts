import * as fc from 'fast-check';
import { createRng, type Rng } from '../core/index';

/** A seeded `Rng`; shrinks towards seed 0. Equal seeds give equal sequences. */
export const arbRng: fc.Arbitrary<Rng> = fc.integer({ min: 0, max: 0xffffffff }).map(createRng);

/** A subset of `items`, keeping their original order. */
export function arbSubset<T>(
  items: readonly T[],
  opts?: { minLength?: number; maxLength?: number },
): fc.Arbitrary<T[]> {
  return fc.subarray([...items], opts);
}

/** A cell `{x, y}` with `0 <= x < w` and `0 <= y < h`. */
export function arbGridCell(w: number, h: number): fc.Arbitrary<{ x: number; y: number }> {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) {
    throw new RangeError(`arbGridCell needs a positive integer width and height, got ${w}x${h}`);
  }
  return fc.record({
    x: fc.integer({ min: 0, max: w - 1 }),
    y: fc.integer({ min: 0, max: h - 1 }),
  });
}

/*
 * Seeded randomness for the world builder: sfc32 seeded through a splitmix32 expander.
 *
 * `fork(label)` derives an independent stream from the generator's root key and the label only,
 * never from how many numbers were drawn, so adding or removing draws in one filler never shifts
 * the numbers another filler sees.
 */

import { fnv1a32 } from './hash';

export interface Rng {
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform integer in [lo, hi], both inclusive. */
  int(lo: number, hi: number): number;
  /** Uniform float in [lo, hi). */
  range(lo: number, hi: number): number;
  chance(p: number): boolean;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: readonly T[]): T[];
  fork(label: string): Rng;
}

function splitmix32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x9e3779b9) | 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    return (z ^ (z >>> 16)) >>> 0;
  };
}

function sfc32(a: number, b: number, c: number, d: number): () => number {
  return () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return t >>> 0;
  };
}

function fromKey(key: number): Rng {
  const expand = splitmix32(key);
  const raw = sfc32(expand(), expand(), expand(), expand());
  for (let i = 0; i < 12; i++) raw();
  const next = () => raw() / 4294967296;
  const rng: Rng = {
    next,
    int(lo, hi) {
      if (hi < lo) throw new Error(`rng.int: empty range ${lo}..${hi}`);
      return lo + Math.floor(next() * (hi - lo + 1));
    },
    range(lo, hi) {
      return lo + next() * (hi - lo);
    },
    chance(p) {
      return next() < p;
    },
    pick(items) {
      if (items.length === 0) throw new Error('rng.pick: no items');
      return items[Math.floor(next() * items.length)] as (typeof items)[number];
    },
    shuffle(items) {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        const tmp = out[i] as (typeof out)[number];
        out[i] = out[j] as (typeof out)[number];
        out[j] = tmp;
      }
      return out;
    },
    fork(label) {
      return fromKey(splitmix32(key ^ fnv1a32(label))());
    },
  };
  return rng;
}

/** A generator for `seed` (any finite number; the integer part modulo 2^32 is used). */
export function createRng(seed: number): Rng {
  if (!Number.isFinite(seed)) throw new Error(`rng: seed must be finite, got ${seed}`);
  return fromKey(Math.trunc(seed) >>> 0);
}

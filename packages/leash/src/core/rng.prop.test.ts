import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { perStep, type Trace } from './domain';
import { createRng } from './rng';

const RUNS = 300;

describe('createRng properties', () => {
  it('equal seeds give equal sequences (req 10)', () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer({ min: 1, max: 50 }), (seed, len) => {
        const a = createRng(seed);
        const b = createRng(seed);
        for (let i = 0; i < len; i++) expect(a.next()).toBe(b.next());
      }),
      { numRuns: RUNS },
    );
  });

  it('next is in [0,1) and int stays in its inclusive range, covering the range', () => {
    let singletons = 0;
    fc.assert(
      fc.property(
        fc.integer(),
        fc.integer({ min: -1000, max: 1000 }),
        fc.integer({ min: 0, max: 20 }),
        (seed, min, span) => {
          const max = min + span;
          if (span === 0) singletons++;
          const r = createRng(seed);
          const seen = new Set<number>();
          for (let i = 0; i < 1000; i++) {
            const x = r.next();
            expect(x >= 0 && x < 1).toBe(true);
            const k = r.int(min, max);
            expect(Number.isInteger(k) && k >= min && k <= max).toBe(true);
            seen.add(k);
          }
          // 1000 draws over <= 21 values hit every value (non-vacuity of the range check).
          // P(some value missed) <= 21*(20/21)^1000 ~ 1e-20 per case; 1000 keeps it well under the 5 s CI test timeout.
          expect(seen.size).toBe(span + 1);
        },
      ),
      { numRuns: RUNS },
    );
    expect(singletons).toBeGreaterThan(0);
  });

  it('different seeds almost always give different first values', () => {
    let differing = 0;
    fc.assert(
      fc.property(fc.integer(), fc.integer(), (a, b) => {
        fc.pre(a >>> 0 !== b >>> 0);
        if (createRng(a).next() !== createRng(b).next()) differing++;
      }),
      { numRuns: RUNS },
    );
    expect(differing).toBeGreaterThan(RUNS * 0.9);
  });
});

describe('perStep properties (req 12)', () => {
  it('reports exactly the transitions where the predicate holds, with their index', () => {
    let flagged = 0;
    let clean = 0;
    fc.assert(
      fc.property(
        fc.integer({ min: -5, max: 5 }),
        fc.array(fc.integer({ min: -3, max: 3 }), { maxLength: 12 }),
        (initial, deltas) => {
          const rule = perStep<number, number>('P1', 'no negative state', (_p, _a, next) =>
            next < 0 ? [{ rule: 'whatever', message: 'negative' }] : [],
          );
          let s = initial;
          const steps = deltas.map((a) => ({ action: a, state: (s += a) }));
          const trace: Trace<number, number> = { initial, steps, grants: new Set() };
          const expected: number[] = [];
          steps.forEach((st, i) => {
            if (st.state < 0) expected.push(i);
          });
          const got = rule.check(trace);
          expect(got.map((v) => v.step)).toEqual(expected);
          expect(got.every((v) => v.rule === 'P1')).toBe(true);
          if (expected.length > 0) flagged++;
          else clean++;
        },
      ),
      { numRuns: RUNS },
    );
    expect(flagged).toBeGreaterThan(30);
    expect(clean).toBeGreaterThan(30);
  });
});

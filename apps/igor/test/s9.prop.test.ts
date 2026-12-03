import { describe, expect, it } from 'vitest';
import { s9 } from '../src/domain/rules/s9';
import { arbGenerated } from './generatedBases';
import { counting, s9CornerHits, s9LimitHits, s9ReversalHits } from './limitCounters';
import { s9Violates } from './oracles';
import { checkRule, expectBalancedTraces, sampleTraces, type RuleCase } from './ruleHarness';

// Random walks (long jumps: the speed cap decides) and single-cell walks (the reversal check
// decides). Robots start loaded or not at random, and random goals make pickups and deliveries
// happen inside the trace.
const UNIT: RuleCase = { focus: 'any', ticks: { unitSteps: true, min: 2, max: 6 } };
const CASES: RuleCase[] = [{ focus: 'any' }, UNIT, { focus: 'cluster', ticks: UNIT.ticks! }];

describe('S9 (properties)', () => {
  it('agrees with an independent oracle', () => {
    for (const c of CASES) checkRule(s9, s9Violates, c, 400);
  });

  it('reaches the exact limit (loaded 1-cell moves) and sees both 90-degree corners and reversals', () => {
    const limit = counting(s9Violates, s9LimitHits);
    const corners = counting(s9Violates, s9CornerHits);
    const reversals = counting(s9Violates, s9ReversalHits);
    for (const c of CASES) {
      checkRule(s9, limit.violates, c, 400);
      checkRule(s9, corners.violates, c, 400);
      checkRule(s9, reversals.violates, c, 400);
    }
    expect(limit.count()).toBeGreaterThan(0);
    expect(corners.count()).toBeGreaterThan(0);
    expect(reversals.count()).toBeGreaterThan(0);
  });

  it('is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s9Violates, UNIT);
  });

  it('names the reversal or the speed in plain English, once per robot and kind', () => {
    let reversal = 0;
    let speed = 0;
    for (const t of sampleTraces(UNIT)) {
      const vs = s9.check(t);
      expect(vs.length > 0).toBe(s9Violates(t));
      for (const v of vs) {
        expect(v.message).toMatch(/^Robot \d is carrying a pallet and would /);
        if (v.message.includes('turn around on the spot')) reversal++;
        if (v.message.includes('cells in one tick')) speed++;
      }
    }
    for (const t of sampleTraces({ focus: 'any' })) {
      for (const v of s9.check(t)) if (v.message.includes('cells in one tick')) speed++;
    }
    expect(reversal).toBeGreaterThan(0);
    expect(speed).toBeGreaterThan(0);
  });
});

// Same oracle, runs and bounds on every generated map x scenario (igor-world requirement 4.10).
const GEN: RuleCase[] = CASES.map((c) => ({ ...c, worlds: arbGenerated }));
const GEN_UNIT = GEN[1]!;
// 70 x 50 maps are slower than the 20 x 14 fixture; CI's 5 s default per test is too short.
describe('generated maps', { timeout: 60_000 }, () => {
  it('S9 agrees with an independent oracle', () => {
    for (const c of GEN) checkRule(s9, s9Violates, c, 400);
  });

  it('S9 reaches the exact limit (loaded 1-cell moves) and sees both 90-degree corners and reversals', () => {
    const limit = counting(s9Violates, s9LimitHits);
    const corners = counting(s9Violates, s9CornerHits);
    const reversals = counting(s9Violates, s9ReversalHits);
    for (const c of GEN) {
      checkRule(s9, limit.violates, c, 400);
      checkRule(s9, corners.violates, c, 400);
      checkRule(s9, reversals.violates, c, 400);
    }
    expect(limit.count()).toBeGreaterThan(0);
    expect(corners.count()).toBeGreaterThan(0);
    expect(reversals.count()).toBeGreaterThan(0);
  });

  it('S9 is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s9Violates, GEN_UNIT);
  });
});

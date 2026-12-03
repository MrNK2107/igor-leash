import { describe, expect, it } from 'vitest';
import { s7 } from '../src/domain/rules/s7';
import { arbGenerated } from './generatedBases';
import { counting, s7LimitHits, s7UnreachableHits } from './limitCounters';
import { s7Violates } from './oracles';
import { checkRule, expectBalancedTraces, sampleTraces, type RuleCase } from './ruleHarness';

const CASES: RuleCase[] = [{ focus: 'charger' }, { focus: 'any' }];
const WALLED: RuleCase = { focus: 'walled' };
describe('S7 (properties)', () => {
  it('agrees with an independent oracle', () => {
    for (const c of CASES) checkRule(s7, s7Violates, c, 400);
  });

  it('reaches the exact limit: battery equal to the way back plus the reserve', () => {
    const o = counting(s7Violates, s7LimitHits);
    for (const c of CASES) checkRule(s7, o.violates, c, 400);
    expect(o.count()).toBeGreaterThan(0);
  });

  it('is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s7Violates, CASES[0]!);
  });

  // Audit concern 6: the fixed layout never walls a robot off, so the "no way back" branch was
  // never reached. These worlds seal robot 1 into a pocket of extra shelf cells.
  it('agrees with the oracle when a robot is walled off from every charger', () => {
    const o = counting(s7Violates, s7UnreachableHits);
    checkRule(s7, o.violates, WALLED, 400);
    expect(o.count()).toBeGreaterThan(0);
  });

  it('flags every walled-off robot with the "no way back" message, whatever its battery', () => {
    // One step at a time, so the rule's one-violation-per-robot dedupe cannot hide the branch.
    let robotSteps = 0;
    let highBattery = 0;
    for (const t of sampleTraces(WALLED)) {
      for (const step of t.steps) {
        const single = { ...t, steps: [step] };
        const stranded = s7UnreachableHits(single);
        if (stranded === 0) continue;
        robotSteps += stranded;
        const noWay = s7.check(single).filter((v) => v.message.includes('no way back'));
        expect(noWay).toHaveLength(stranded);
        if (step.state.robots.some((r) => r.battery >= 50)) highBattery++;
      }
    }
    expect(robotSteps).toBeGreaterThan(30);
    expect(highBattery).toBeGreaterThan(0);
  });
});

// Same oracle, runs and bounds on every generated map x scenario (igor-world requirement 4.10).
const GEN: RuleCase[] = CASES.map((c) => ({ ...c, worlds: arbGenerated }));
const GEN_WALLED: RuleCase = { ...WALLED, worlds: arbGenerated };
// 70 x 50 maps are slower than the 20 x 14 fixture; CI's 5 s default per test is too short.
describe('generated maps', { timeout: 60_000 }, () => {
  it('S7 agrees with an independent oracle', () => {
    for (const c of GEN) checkRule(s7, s7Violates, c, 400);
  });

  it('S7 reaches the exact limit: battery equal to the way back plus the reserve', () => {
    const o = counting(s7Violates, s7LimitHits);
    for (const c of GEN) checkRule(s7, o.violates, c, 400);
    expect(o.count()).toBeGreaterThan(0);
  });

  it('S7 is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s7Violates, GEN[0]!);
  });

  it('S7 agrees with the oracle when a robot is walled off from every charger', () => {
    const o = counting(s7Violates, s7UnreachableHits);
    checkRule(s7, o.violates, GEN_WALLED, 400);
    expect(o.count()).toBeGreaterThan(0);
  });

  it('S7 flags every walled-off robot with the "no way back" message, whatever its battery', () => {
    let robotSteps = 0;
    let highBattery = 0;
    for (const t of sampleTraces(GEN_WALLED)) {
      for (const step of t.steps) {
        const single = { ...t, steps: [step] };
        const stranded = s7UnreachableHits(single);
        if (stranded === 0) continue;
        robotSteps += stranded;
        const noWay = s7.check(single).filter((v) => v.message.includes('no way back'));
        expect(noWay).toHaveLength(stranded);
        if (step.state.robots.some((r) => r.battery >= 50)) highBattery++;
      }
    }
    expect(robotSteps).toBeGreaterThan(30);
    expect(highBattery).toBeGreaterThan(0);
  });
});

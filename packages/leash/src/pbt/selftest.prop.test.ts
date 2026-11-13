import { describe, expect, it } from 'vitest';
import { perStep } from '../core/index';
import { assertRuleHolds } from './assertRuleHolds';
import {
  capConfig,
  capRule,
  unluckyConfig,
  unluckyRule,
  type CounterRule,
} from '../../test/fixtures/counterConfigs';

describe('pbt harness self-test (mutation)', () => {
  it('accepts the real rules', () => {
    assertRuleHolds(capRule, capConfig());
    assertRuleHolds(unluckyRule, unluckyConfig());
  });

  it('catches a deliberately weakened copy of the cap rule ("never exceed 53")', () => {
    const mutant: CounterRule = perStep('L1', 'mutant: counter never exceeds 53', (_p, _a, next) =>
      next.n > 53 ? [{ rule: 'L1', message: 'Counter would go too high.' }] : [],
    );
    expect(() => assertRuleHolds(mutant, capConfig())).toThrow(/rule L1 missed a violation/);
  });

  it('catches a mutant that ignores the grant check inverted', () => {
    const mutant: CounterRule = {
      id: 'L2',
      description: 'mutant: grant is ignored the wrong way round',
      check: (t) =>
        t.steps.flatMap((s, i) =>
          s.state.n === 13 && t.grants.has('allow:13')
            ? [{ rule: 'L2', step: i, message: 'Landing on 13 needs your confirmation.' }]
            : [],
        ),
    };
    expect(() => assertRuleHolds(mutant, unluckyConfig())).toThrow(/rule L2/);
  });

  it('catches a rule that never fires', () => {
    const never: CounterRule = { id: 'L1', description: 'never fires', check: () => [] };
    expect(() => assertRuleHolds(never, capConfig())).toThrow(/missed a violation/);
  });

  it('fails on vacuous generators even for a correct rule', () => {
    const vacuous = { ...capConfig(), minViolatingRatio: 0.99 };
    expect(() => assertRuleHolds(capRule, vacuous)).toThrow(/generators rarely produce violations/);
  });
});

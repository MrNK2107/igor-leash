import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { perStep } from '../core/index';
import { makeCounterDomain } from '../../test/fixtures/counter';
import { assertRuleHolds } from './assertRuleHolds';
import {
  capConfig,
  capRule,
  unluckyConfig,
  unluckyRule,
  type CounterRule,
} from '../../test/fixtures/counterConfigs';

function messageOf(f: () => void): string {
  try {
    f();
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  return '';
}

describe('assertRuleHolds (core loop)', () => {
  it('passes for the correct rules', () => {
    expect(() => assertRuleHolds(capRule, capConfig())).not.toThrow();
    expect(() => assertRuleHolds(unluckyRule, unluckyConfig())).not.toThrow();
  });

  it('fails with a readable counterexample when a rule misses a violation', () => {
    const lax: CounterRule = perStep('L1', 'lax', (_p, _a, next) =>
      next.n > 53 ? [{ rule: 'L1', message: 'too high' }] : [],
    );
    const msg = messageOf(() => assertRuleHolds(lax, capConfig()));
    expect(msg).toContain('rule L1 missed a violation');
    expect(msg).toContain('seed:');
    expect(msg).toContain('initial: {"n":');
    expect(msg).toContain('change the counter by');
  });

  it('fails when a rule rejects a safe plan', () => {
    const strict: CounterRule = perStep('L1', 'strict', (_p, _a, next) =>
      next.n > 49 ? [{ rule: 'L1', message: 'too high' }] : [],
    );
    expect(messageOf(() => assertRuleHolds(strict, capConfig()))).toContain(
      'rule L1 rejected a safe plan',
    );
  });

  it('reports a rule that throws', () => {
    const boom: CounterRule = {
      id: 'L1',
      description: 'throws',
      check() {
        throw new Error('kaboom');
      },
    };
    expect(messageOf(() => assertRuleHolds(boom, capConfig()))).toMatch(/L1 threw.*kaboom/);
  });

  it('shrinks to a small counterexample', () => {
    const lax: CounterRule = perStep('L1', 'lax', (_p, _a, next) =>
      next.n > 53 ? [{ rule: 'L1', message: 'too high' }] : [],
    );
    const msg = messageOf(() => assertRuleHolds(lax, capConfig()));
    // The shrunk trace is a single step that lands on 51..53.
    expect(msg).toContain('step 0:');
    expect(msg).not.toContain('step 3:');
  });

  it('is seedable: the same seed reproduces the same counterexample', () => {
    const lax: CounterRule = perStep('L1', 'lax', (_p, _a, next) =>
      next.n > 53 ? [{ rule: 'L1', message: 'too high' }] : [],
    );
    const a = messageOf(() => assertRuleHolds(lax, { ...capConfig(), seed: 7 }));
    const b = messageOf(() => assertRuleHolds(lax, { ...capConfig(), seed: 7 }));
    expect(a).not.toBe('');
    expect(a).toBe(b);
    expect(a).toContain('seed: 7');
  });

  it('skips cases where apply throws, but fails if most of them do', () => {
    const picky = makeCounterDomain({
      apply(s, a) {
        if (a.by === 99) throw new Error('bad');
        return { n: s.n + a.by };
      },
    });
    const mostlyBad = {
      ...capConfig(),
      domain: picky,
      actions: () => fc.array(fc.constant({ by: 99 }), { minLength: 1, maxLength: 2 }),
    };
    expect(messageOf(() => assertRuleHolds(capRule, mostlyBad))).toContain('mostly unusable');
  });
});

describe('assertRuleHolds (non-vacuity and message quality)', () => {
  it('fails when the generators never produce a violation', () => {
    const cfg = {
      ...capConfig(),
      states: fc.record({ n: fc.integer({ min: 0, max: 5 }) }),
      actions: () => fc.array(fc.record({ by: fc.integer({ min: 0, max: 1 }) }), { maxLength: 3 }),
    };
    expect(messageOf(() => assertRuleHolds(capRule, cfg))).toContain(
      'generators rarely produce violations for L1',
    );
  });

  it('honours minViolatingRatio', () => {
    // The correct rule on generators that violate often passes at 5% but not at 100%.
    expect(() => assertRuleHolds(capRule, capConfig())).not.toThrow();
    expect(
      messageOf(() => assertRuleHolds(capRule, { ...capConfig(), minViolatingRatio: 1 })),
    ).toContain('rarely produce');
  });

  it('fails on placeholder text in a violation message', () => {
    const sloppy: CounterRule = perStep('L1', 'sloppy', (_p, _a, next) =>
      next.n > 50 ? [{ rule: 'L1', message: `Counter is ${undefined}` }] : [],
    );
    expect(messageOf(() => assertRuleHolds(sloppy, capConfig()))).toContain('placeholder text');
    const objecty: CounterRule = perStep('L1', 'objecty', (_p, _a, next) =>
      next.n > 50 ? [{ rule: 'L1', message: `Counter is ${{}}` }] : [],
    );
    expect(messageOf(() => assertRuleHolds(objecty, capConfig()))).toContain('placeholder text');
  });

  it('fails on an empty message and on a wrong rule id', () => {
    const empty: CounterRule = {
      id: 'L1',
      description: 'empty',
      check: (t) => (t.steps.some((s) => s.state.n > 50) ? [{ rule: 'L1', message: '  ' }] : []),
    };
    expect(messageOf(() => assertRuleHolds(empty, capConfig()))).toContain('no message');
    const wrongId: CounterRule = {
      id: 'L1',
      description: 'wrong id',
      check: (t) => (t.steps.some((s) => s.state.n > 50) ? [{ rule: 'L9', message: 'x' }] : []),
    };
    expect(messageOf(() => assertRuleHolds(wrongId, capConfig()))).toContain('not "L1"');
  });
});

import { describe, expect, it } from 'vitest';
import { perStep, type Trace } from './domain';

type S = number;
type A = number;

describe('perStep', () => {
  const rule = perStep<S, A>('R1', 'no step may land on 5', (prev, action, next, i) =>
    next === 5
      ? [{ rule: 'ignored', message: `step ${i}: ${prev} + ${action} = 5`, subject: 'x' }]
      : [],
  );

  it('keeps id and description', () => {
    expect(rule.id).toBe('R1');
    expect(rule.description).toBe('no step may land on 5');
  });

  it('attaches the step index and the rule id to each violation', () => {
    const trace: Trace<S, A> = {
      initial: 0,
      steps: [
        { action: 2, state: 2 },
        { action: 3, state: 5 },
        { action: 1, state: 6 },
        { action: -1, state: 5 },
      ],
      grants: new Set(),
    };
    const vs = rule.check(trace);
    expect(vs.map((v) => [v.rule, v.step, v.subject])).toEqual([
      ['R1', 1, 'x'],
      ['R1', 3, 'x'],
    ]);
    expect(vs[0]?.message).toBe('step 1: 2 + 3 = 5');
  });

  it('passes prev/next in order, starting from the initial state', () => {
    const seen: [number, number][] = [];
    const r = perStep<S, A>('R2', 'record', (prev, _a, next) => {
      seen.push([prev, next]);
      return [];
    });
    r.check({
      initial: 10,
      steps: [
        { action: 1, state: 11 },
        { action: 1, state: 12 },
      ],
      grants: new Set(),
    });
    expect(seen).toEqual([
      [10, 11],
      [11, 12],
    ]);
  });

  it('returns nothing for an empty trace', () => {
    expect(rule.check({ initial: 5, steps: [], grants: new Set() })).toEqual([]);
  });
});

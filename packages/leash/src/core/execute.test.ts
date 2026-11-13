import { describe, expect, it } from 'vitest';
import { makeCounterDomain, type CounterAction } from './__fixtures__/counter';
import { execute, replay, verify, type VerifiedPlan } from './verify';

const d = makeCounterDomain();
const plan = {
  summary: 's',
  steps: [
    { verb: 'add', args: { amount: 5 } },
    { verb: 'add', args: { amount: 7 } },
  ],
};

function approved(grants: string[] = []): VerifiedPlan<CounterAction> {
  const v = verify(d, { n: 0 }, plan, { grants });
  if (v.status !== 'approved') throw new Error('expected approved');
  return v.verified;
}

describe('execute / replay (req 8)', () => {
  it('execute returns the same final state as the last step of replay', () => {
    const v = approved();
    const trace = replay(d, { n: 0 }, v);
    expect(trace.steps.map((s) => s.state.n)).toEqual([5, 12]);
    expect(trace.initial).toEqual({ n: 0 });
    expect(execute(d, { n: 0 }, v)).toEqual(trace.steps[trace.steps.length - 1]?.state);
  });

  it('replay carries the grants the plan was verified under', () => {
    expect([...replay(d, { n: 0 }, approved(['g1'])).grants]).toEqual(['g1']);
  });

  it('does not mutate the input state', () => {
    const s = { n: 0 };
    execute(d, s, approved());
    expect(s).toEqual({ n: 0 });
  });

  it('a VerifiedPlan is frozen, so its actions cannot be altered after approval', () => {
    const v = approved();
    expect(Object.isFrozen(v)).toBe(true);
    expect(Object.isFrozen(v.actions)).toBe(true);
  });

  it('only accepts a VerifiedPlan (compile-time brand)', () => {
    const forged = { plan, actions: [{ by: 1000 }] };
    // @ts-expect-error a plain object is not a VerifiedPlan: the brand is required
    expect(() => execute(d, { n: 0 }, forged)).toThrow(/VerifiedPlan/);
    // @ts-expect-error same for replay
    expect(() => replay(d, { n: 0 }, forged)).toThrow(/VerifiedPlan/);
    // @ts-expect-error a raw (unverified) plan is not accepted either
    expect(() => execute(d, { n: 0 }, plan)).toThrow();
  });
});

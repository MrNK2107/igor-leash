import { describe, expect, it } from 'vitest';
import {
  UNLUCKY_GRANT,
  capRule,
  makeCounterDomain,
  type CounterAction,
  type CounterState,
} from './__fixtures__/counter';
import type { Rule, Violation } from './domain';
import { err, ok } from './result';
import { verify } from './verify';

const add = (amount: number) => ({ verb: 'add', args: { amount } });
const plan = (...steps: unknown[]) => ({ summary: 'test', steps });
const at = (n: number): CounterState => ({ n });

function rejectedWith(v: ReturnType<typeof verify>): readonly Violation[] {
  if (v.status !== 'rejected') throw new Error('expected rejected');
  return v.violations;
}

describe('verify', () => {
  const d = makeCounterDomain();

  it('approves a safe plan (req 7)', () => {
    const v = verify(d, at(0), plan(add(5), add(10)));
    expect(v.status).toBe('approved');
    if (v.status === 'approved') expect(v.verified.actions).toEqual([{ by: 5 }, { by: 10 }]);
  });

  it('approves the empty plan', () => {
    expect(verify(d, at(0), plan()).status).toBe('approved');
  });

  it('rejects malformed plans with rule "schema" in plain English (req 1)', () => {
    for (const bad of [null, 'go', 12, [], {}, { summary: 1, steps: [] }]) {
      const vs = rejectedWith(verify(d, at(0), bad));
      expect(vs.length).toBeGreaterThan(0);
      expect(vs.every((x) => x.rule === 'schema' && x.message.length > 10)).toBe(true);
    }
  });

  it('rejects unknown verbs, names, enum values and coordinates with "schema" (req 2)', () => {
    const cases = [
      plan({ verb: 'fly', args: {} }),
      plan({ verb: 'reset', args: { who: { ref: 'ghost' } } }),
      plan({ verb: 'reset', args: { who: 'main' } }),
      plan({ verb: 'reset', args: { who: { x: 1, y: 2 } } }),
      plan({ verb: 'reset', args: { who: 3 } }),
    ];
    for (const c of cases) {
      const vs = rejectedWith(verify(d, at(0), c));
      expect(vs.length).toBeGreaterThan(0);
      expect(vs.every((x) => x.rule === 'schema')).toBe(true);
    }
  });

  it('tags the schema violation with the failing step index', () => {
    const vs = rejectedWith(verify(d, at(0), plan(add(1), { verb: 'fly', args: {} })));
    expect(vs[0]?.step).toBe(1);
    expect(vs[0]?.message).toContain('Step 2');
  });

  it('rejects with "resolve" when compile fails, and never calls apply (req 3)', () => {
    let applied = 0;
    const dd = makeCounterDomain({
      apply: (s, a) => {
        applied++;
        return { n: s.n + a.by };
      },
    });
    const vs = rejectedWith(
      verify(dd, at(0), plan(add(1), { verb: 'reset', args: { who: { ref: 'spare' } } })),
    );
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ rule: 'resolve', step: 1, subject: 'spare' });
    expect(applied).toBe(0);
  });

  it('rejects when a rule fails, with a plain-English message (req 4, 5)', () => {
    const vs = rejectedWith(verify(d, at(45), plan(add(10))));
    expect(vs).toEqual([
      { rule: 'L1', step: 0, message: 'Counter would reach 55, above the limit of 50.' },
    ]);
  });

  it('collects all violations ordered by step then rule id, without duplicates (req 5)', () => {
    const dup: Rule<CounterState, CounterAction> = {
      id: 'A0',
      description: 'emits out of order, with a duplicate',
      check: () => [
        { rule: 'A0', step: 2, message: 'm' },
        { rule: 'A0', step: 0, message: 'm' },
        { rule: 'A0', step: 2, message: 'm' },
      ],
    };
    const dd = makeCounterDomain({ rules: [makeCounterDomain().rules[1]!, dup, capRule] });
    // 0 -> 13 (L2 step 0) -> 50 -> 60 (L1 step 2)
    const vs = rejectedWith(verify(dd, at(0), plan(add(13), add(37), add(10))));
    expect(vs.map((x) => `${x.step}:${x.rule}`)).toEqual(['0:A0', '0:L2', '2:A0', '2:L1']);
  });

  it('turns a throwing compile into "internal" (req 6)', () => {
    const vs = rejectedWith(verify(d, at(0), plan({ verb: 'boom', args: {} })));
    expect(vs).toHaveLength(1);
    expect(vs[0]?.rule).toBe('internal');
  });

  it('turns a throwing apply into "internal" (req 6)', () => {
    const dd = makeCounterDomain({
      apply: () => {
        throw new Error('kaput');
      },
    });
    const vs = rejectedWith(verify(dd, at(0), plan(add(1))));
    expect(vs[0]?.rule).toBe('internal');
    expect(vs[0]?.message).toContain('kaput');
  });

  it('turns a throwing rule into "internal" naming the rule, and still runs the others (req 6)', () => {
    const boom: Rule<CounterState, CounterAction> = {
      id: 'X1',
      description: 'throws',
      check: () => {
        throw new Error('rule bug');
      },
    };
    const dd = makeCounterDomain({ rules: [boom, capRule] });
    const vs = rejectedWith(verify(dd, at(49), plan(add(5))));
    expect(vs.map((x) => x.rule).sort()).toEqual(['L1', 'internal']);
    expect(vs.find((x) => x.rule === 'internal')?.subject).toBe('X1');
  });

  it('turns a throwing catalog into "internal"', () => {
    const dd = makeCounterDomain({
      catalog: () => {
        throw new Error('no catalog');
      },
    });
    expect(rejectedWith(verify(dd, at(0), plan()))[0]?.rule).toBe('internal');
  });

  it('rejects when compile fails without giving a reason', () => {
    const dd = makeCounterDomain({ compile: () => err([]) });
    expect(rejectedWith(verify(dd, at(0), plan()))[0]?.rule).toBe('internal');
  });

  it('rejects duplicate rule ids (req 13)', () => {
    const dd = makeCounterDomain({ rules: [capRule, capRule] });
    const vs = rejectedWith(verify(dd, at(0), plan(add(1))));
    expect(vs[0]).toMatchObject({ rule: 'internal', subject: 'L1' });
  });

  it.each(['schema', 'resolve', 'internal'])('rejects the reserved rule id "%s" (req 13)', (id) => {
    const rule: Rule<CounterState, CounterAction> = {
      id,
      description: 'reserved',
      check: () => [],
    };
    const dd = makeCounterDomain({ rules: [rule] });
    const vs = rejectedWith(verify(dd, at(0), plan()));
    expect(vs[0]).toMatchObject({ rule: 'internal', subject: id });
  });

  it('exposes grants read-only on the trace and the plan cannot set them (req 11)', () => {
    expect(rejectedWith(verify(d, at(0), plan(add(13))))[0]?.rule).toBe('L2');
    expect(verify(d, at(0), plan(add(13)), { grants: [UNLUCKY_GRANT] }).status).toBe('approved');
    // A plan trying to smuggle a grant fails the schema.
    const sneaky = { summary: 's', grants: [UNLUCKY_GRANT], steps: [add(13)] };
    expect(rejectedWith(verify(d, at(0), sneaky))[0]?.rule).toBe('schema');
    const stepGrant = { summary: 's', steps: [{ ...add(13), grants: [UNLUCKY_GRANT] }] };
    expect(rejectedWith(verify(d, at(0), stepGrant))[0]?.rule).toBe('schema');
  });

  it('passes the same Set contents to rules as supplied grants', () => {
    let seen: ReadonlySet<string> | undefined;
    const spy: Rule<CounterState, CounterAction> = {
      id: 'SPY',
      description: 'records grants',
      check: (t) => {
        seen = t.grants;
        return [];
      },
    };
    verify(makeCounterDomain({ rules: [spy] }), at(0), plan(), { grants: ['a', 'b', 'a'] });
    expect([...(seen ?? [])].sort()).toEqual(['a', 'b']);
  });

  it('is deterministic: equal inputs give deeply equal verdicts (req 9)', () => {
    const p = plan(add(13), add(40));
    expect(verify(d, at(0), p, { seed: 3 })).toEqual(verify(d, at(0), p, { seed: 3 }));
    const q = plan(add(1));
    expect(verify(d, at(0), q, { seed: 3 })).toEqual(verify(d, at(0), q, { seed: 3 }));
  });

  it('seeds the rng handed to compile', () => {
    const draws: number[] = [];
    const dd = makeCounterDomain({
      compile: (_p, _s, env) => {
        draws.push(env.rng.next());
        return ok([]);
      },
    });
    verify(dd, at(0), plan(), { seed: 5 });
    verify(dd, at(0), plan(), { seed: 5 });
    verify(dd, at(0), plan(), { seed: 6 });
    expect(draws[0]).toBe(draws[1]);
    expect(draws[0]).not.toBe(draws[2]);
  });
});

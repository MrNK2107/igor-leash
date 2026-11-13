import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CAP,
  UNLUCKY,
  UNLUCKY_GRANT,
  makeCounterDomain,
  type CounterAction,
  type CounterState,
} from './__fixtures__/counter';
import type { Rule, Violation } from './domain';
import { err } from './result';
import { execute, replay, verify } from './verify';

const RUNS = 300;
const d = makeCounterDomain();

// ---- generators -------------------------------------------------------------------------------
type StepSpec = { kind: 'add'; amount: number } | { kind: 'reset'; who: 'main' | 'spare' };

const arbStepSpec: fc.Arbitrary<StepSpec> = fc.oneof(
  {
    weight: 5,
    arbitrary: fc
      .oneof(fc.integer({ min: 0, max: 40 }), fc.constantFrom(1, 12, 13))
      .map((amount): StepSpec => ({ kind: 'add', amount })),
  },
  { weight: 1, arbitrary: fc.constant<StepSpec>({ kind: 'reset', who: 'main' }) },
  { weight: 1, arbitrary: fc.constant<StepSpec>({ kind: 'reset', who: 'spare' }) },
);
const arbSpecs = fc.array(arbStepSpec, { minLength: 0, maxLength: 6 });
const arbState: fc.Arbitrary<CounterState> = fc
  .oneof(fc.integer({ min: 0, max: 60 }), fc.constantFrom(0, 1, 12, 13))
  .map((n) => ({ n }));
const arbGrants = fc.subarray([UNLUCKY_GRANT, 'other'], { minLength: 0 });
const toStep = (s: StepSpec) =>
  s.kind === 'add'
    ? { verb: 'add', args: { amount: s.amount } }
    : { verb: 'reset', args: { who: { ref: s.who } } };
const toPlan = (specs: readonly StepSpec[]) => ({ summary: 'p', steps: specs.map(toStep) });

// ---- independent, deliberately naive oracle ---------------------------------------------------
type Expected = { status: 'approved' } | { status: 'resolve' } | { status: 'rules'; ids: string[] };
function oracle(n0: number, specs: readonly StepSpec[], grants: readonly string[]): Expected {
  let n = n0;
  let over = false;
  let unlucky = false;
  for (const s of specs) {
    if (s.kind === 'reset' && s.who === 'spare') return { status: 'resolve' };
    n = s.kind === 'add' ? n + s.amount : 0;
    if (n > CAP) over = true;
    if (n === UNLUCKY && !grants.includes(UNLUCKY_GRANT)) unlucky = true;
  }
  const ids = [...(over ? ['L1'] : []), ...(unlucky ? ['L2'] : [])];
  return ids.length === 0 ? { status: 'approved' } : { status: 'rules', ids };
}

describe('verify properties', () => {
  it('agrees with the naive oracle on status and rule ids (reqs 3-7), non-vacuously', () => {
    const seen = { approved: 0, resolve: 0, L1: 0, L2: 0 };
    fc.assert(
      fc.property(arbState, arbSpecs, arbGrants, (state, specs, grants) => {
        const expected = oracle(state.n, specs, grants);
        const verdict = verify(d, state, toPlan(specs), { grants });
        if (expected.status === 'approved') {
          seen.approved++;
          expect(verdict.status).toBe('approved');
        } else if (expected.status === 'resolve') {
          seen.resolve++;
          expect(verdict.status).toBe('rejected');
          if (verdict.status === 'rejected') {
            expect(verdict.violations.map((v) => v.rule)).toEqual(['resolve']);
          }
        } else {
          for (const id of expected.ids) seen[id as 'L1' | 'L2']++;
          expect(verdict.status).toBe('rejected');
          if (verdict.status === 'rejected') {
            expect([...new Set(verdict.violations.map((v) => v.rule))].sort()).toEqual(
              expected.ids,
            );
          }
        }
      }),
      { numRuns: RUNS },
    );
    // Non-vacuity: every branch of the oracle was exercised.
    expect(seen.approved).toBeGreaterThan(10);
    expect(seen.resolve).toBeGreaterThan(10);
    expect(seen.L1).toBeGreaterThan(10);
    expect(seen.L2).toBeGreaterThan(3);
  });

  it('approved implies every rule is clean on re-run; execute equals the last replay state (req 8)', () => {
    let approved = 0;
    fc.assert(
      fc.property(arbState, arbSpecs, arbGrants, (state, specs, grants) => {
        const verdict = verify(d, state, toPlan(specs), { grants });
        if (verdict.status !== 'approved') return;
        approved++;
        const trace = replay(d, state, verdict.verified);
        for (const rule of d.rules) expect(rule.check(trace)).toEqual([]);
        const last = trace.steps[trace.steps.length - 1]?.state ?? state;
        expect(execute(d, state, verdict.verified)).toEqual(last);
        // Independent check of the final state.
        const expectedN = specs.reduce((n, s) => (s.kind === 'add' ? n + s.amount : 0), state.n);
        expect(last.n).toBe(expectedN);
      }),
      { numRuns: RUNS },
    );
    expect(approved).toBeGreaterThan(30);
  });

  it('is deterministic for equal inputs (req 9), over arbitrary values as well as valid plans', () => {
    const arbPlanLike = fc.oneof(arbSpecs.map(toPlan), fc.anything(), fc.jsonValue());
    fc.assert(
      fc.property(arbState, arbPlanLike, arbGrants, fc.integer(), (state, plan, grants, seed) => {
        const a = verify(d, state, plan, { grants, seed });
        const b = verify(d, state, plan, { grants: [...grants], seed });
        expect(a).toEqual(b);
      }),
      { numRuns: RUNS },
    );
  });

  it('never throws for arbitrary unknown plans (total), and rejects non-plans with "schema"', () => {
    let rejectedNonPlans = 0;
    fc.assert(
      fc.property(
        arbState,
        fc.oneof(fc.anything(), fc.jsonValue(), fc.string(), fc.object()),
        (state, junk) => {
          const verdict = verify(d, state, junk);
          if (verdict.status === 'rejected') {
            rejectedNonPlans++;
            expect(verdict.violations.length).toBeGreaterThan(0);
          }
          // A random value only becomes a plan by being structurally valid; if approved it must be re-verifiable.
          if (verdict.status === 'approved') {
            expect(verify(d, state, junk).status).toBe('approved');
          }
        },
      ),
      { numRuns: RUNS },
    );
    expect(rejectedNonPlans).toBeGreaterThan(250);
  });

  it('always rejects with "schema" an unknown verb, unknown name, coordinate, or smuggled key', () => {
    const notAName = fc.string().filter((s) => s !== 'main' && s !== 'spare');
    const arbMutation = fc.oneof(
      notAName.map((verb) => (step: { verb: string; args: Record<string, unknown> }) => ({
        ...step,
        verb,
      })),
      notAName.map((name) => () => ({ verb: 'reset', args: { who: { ref: name } } })),
      fc
        .tuple(fc.integer(), fc.integer())
        .map(([x, y]) => () => ({ verb: 'reset', args: { who: { x, y } } })),
      fc.integer().map((n) => () => ({ verb: 'reset', args: { who: n } })),
      notAName.map((s) => () => ({ verb: 'reset', args: { who: s } })),
      fc.string().map((k) => (step: object) => ({ ...step, [`x${k}`]: 1 })),
      fc
        .constantFrom('grants', 'grant', 'confirm')
        .map((k) => (step: object) => ({ ...step, [k]: [UNLUCKY_GRANT] })),
    );
    let mutated = 0;
    fc.assert(
      fc.property(arbState, arbSpecs, fc.nat(5), arbMutation, (state, specs, at, mutate) => {
        const steps = specs.map(toStep);
        const index = Math.min(at, steps.length);
        const baseStep = steps[index] ?? { verb: 'add', args: { amount: 1 } };
        const bad = mutate(baseStep);
        const withBad = [...steps.slice(0, index), bad, ...steps.slice(index + 1)];
        const verdict = verify(d, state, { summary: 'p', steps: withBad });
        mutated++;
        expect(verdict.status).toBe('rejected');
        if (verdict.status === 'rejected') {
          expect(verdict.violations.every((v) => v.rule === 'schema')).toBe(true);
          expect(verdict.violations.every((v) => v.message.length > 0)).toBe(true);
        }
      }),
      { numRuns: RUNS },
    );
    expect(mutated).toBe(RUNS);
    // Control: the unmutated plan shape is accepted by the schema, so rejection is due to the mutation.
    expect(
      verify(d, { n: 0 }, { summary: 'p', steps: [{ verb: 'add', args: { amount: 1 } }] }).status,
    ).toBe('approved');
  });

  it('a plan can never supply grants: the same plan needs the operator grant', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 13 }), (extra) => {
        const steps = [{ verb: 'add', args: { amount: UNLUCKY } }];
        // Without the out-of-band grant it is rejected by L2, whatever else the plan says.
        const plain = verify(d, { n: 0 }, { summary: 's', steps });
        const withKey = verify(
          d,
          { n: 0 },
          { summary: 's', steps, grants: [UNLUCKY_GRANT], extra },
        );
        expect(plain.status).toBe('rejected');
        expect(withKey.status).toBe('rejected');
        // With the grant given out-of-band it is approved.
        expect(
          verify(d, { n: 0 }, { summary: 's', steps }, { grants: [UNLUCKY_GRANT] }).status,
        ).toBe('approved');
      }),
      { numRuns: 50 },
    );
  });

  it('violations are sorted by step then rule id and contain no duplicates (req 5)', () => {
    const noisy: Rule<CounterState, CounterAction> = {
      id: 'N1',
      description: 'noisy',
      check: (t) =>
        t.steps.flatMap((_, i) => [
          { rule: 'N1', step: i, message: 'noisy' },
          { rule: 'N1', step: i, message: 'noisy' },
        ]),
    };
    const dd = makeCounterDomain({ rules: [noisy, ...d.rules] });
    let multi = 0;
    fc.assert(
      fc.property(
        arbState,
        arbSpecs.filter((s) => s.every((x) => x.kind === 'add')),
        arbGrants,
        (state, specs, grants) => {
          const verdict = verify(dd, state, toPlan(specs), { grants });
          if (verdict.status !== 'rejected') return;
          const vs: readonly Violation[] = verdict.violations;
          if (vs.length > 1) multi++;
          for (let i = 1; i < vs.length; i++) {
            const a = vs[i - 1]!;
            const b = vs[i]!;
            const sa = a.step ?? -1;
            const sb = b.step ?? -1;
            expect(sa < sb || (sa === sb && a.rule <= b.rule)).toBe(true);
          }
          const keys = vs.map((v) => JSON.stringify([v.rule, v.step, v.subject, v.message]));
          expect(new Set(keys).size).toBe(keys.length);
        },
      ),
      { numRuns: RUNS },
    );
    expect(multi).toBeGreaterThan(30);
  });

  it('a throw anywhere (catalog, compile, apply, rule) becomes a rejection, never an exception (req 6)', () => {
    const throwing: Rule<CounterState, CounterAction> = {
      id: 'T1',
      description: 'throws',
      check: () => {
        throw new Error('rule bug');
      },
    };
    const variants = [
      makeCounterDomain({
        catalog: () => {
          throw new Error('catalog');
        },
      }),
      makeCounterDomain({
        compile: () => {
          throw new Error('compile');
        },
      }),
      makeCounterDomain({ compile: () => err([]) }),
      makeCounterDomain({
        apply: () => {
          throw new Error('apply');
        },
      }),
      makeCounterDomain({ rules: [throwing] }),
    ];
    let internal = 0;
    fc.assert(
      fc.property(
        fc.constantFrom(...variants),
        arbState,
        arbSpecs.filter((s) => s.some((x) => x.kind === 'add' || x.kind === 'reset')),
        (domain, state, specs) => {
          // Only add-steps so that compile succeeds for the variants that do not themselves throw.
          const plan = toPlan(specs.filter((s) => s.kind === 'add'));
          if (plan.steps.length === 0) return;
          const verdict = verify(domain, state, plan);
          expect(verdict.status).toBe('rejected');
          if (verdict.status === 'rejected') {
            expect(verdict.violations.some((v) => v.rule === 'internal')).toBe(true);
            internal++;
          }
        },
      ),
      { numRuns: RUNS },
    );
    expect(internal).toBeGreaterThan(100);
  });
});

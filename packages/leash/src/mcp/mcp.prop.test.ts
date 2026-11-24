import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { execute, verify, type Plan } from '../core/index';
import { makeCounterDomain, UNLUCKY_GRANT, type CounterState } from '../../test/fixtures/counter';
import { createSession, planIdOf } from './session';
import { createTools, type ToolOutput } from './tools';

const domain = makeCounterDomain();

const arbStep = fc.oneof(
  fc.integer({ min: 0, max: 25 }).map((amount) => ({ verb: 'add', args: { amount } })),
  fc.constant({ verb: 'reset', args: { who: { ref: 'main' } } }),
);
const arbPlan: fc.Arbitrary<Plan> = fc.record({
  summary: fc.string({ maxLength: 20 }),
  steps: fc.array(arbStep, { maxLength: 5 }),
});
const arbStart = fc.integer({ min: 0, max: 30 });

function session(n: number, seed: number) {
  const s = createSession(domain, { initialState: () => ({ n }), seed });
  const tools = createTools<CounterState, { by: number }>();
  const call = (name: string, input: unknown): ToolOutput => {
    const t = tools.find((x) => x.name === name);
    if (t === undefined) throw new Error(name);
    return t.run(s, input);
  };
  return { call };
}

function ok(out: ToolOutput): Record<string, unknown> {
  if (!out.ok) throw new Error(`${out.error.kind}: ${out.error.message}`);
  return out.data;
}

describe('leash/mcp properties', () => {
  it('replay of an approved plan ends in the state execute produces; both match the MCP verdict', () => {
    let approved = 0;
    let rejected = 0;
    let withSteps = 0;
    fc.assert(
      fc.property(
        arbStart,
        arbPlan,
        fc.boolean(),
        fc.integer({ min: 0, max: 1000 }),
        (n, plan, grant, seed) => {
          const grants = grant ? [UNLUCKY_GRANT] : [];
          const { call } = session(n, seed);
          const proposed = ok(call('propose_plan', { plan }));
          expect(proposed['valid']).toBe(true);
          const planId = proposed['planId'] as string;
          const verdict = ok(call('verify_plan', { planId, grants }));
          const direct = verify(domain, { n }, plan, { grants, seed });
          // The MCP verdict equals what verify says directly.
          expect(verdict['status']).toBe(direct.status);
          if (direct.status === 'rejected') {
            rejected++;
            expect(verdict['violations']).toEqual(
              direct.violations.map((v) => ({
                rule: v.rule,
                message: v.message,
                ...(v.step === undefined ? {} : { step: v.step }),
                ...(v.subject === undefined ? {} : { subject: v.subject }),
              })),
            );
            const r = call('replay', { planId });
            expect(r.ok).toBe(false);
            return;
          }
          approved++;
          const replayed = ok(call('replay', { planId }));
          const steps = replayed['steps'] as { state: CounterState }[];
          const final =
            steps.length > 0 ? (steps[steps.length - 1] as { state: CounterState }).state : { n };
          if (steps.length > 0) withSteps++;
          expect(final).toEqual(execute(domain, { n }, direct.verified));
        },
      ),
      { numRuns: 300, seed: 20261113 },
    );
    // Non-vacuity: both outcomes and non-empty replays really happen.
    expect(approved).toBeGreaterThan(30);
    expect(rejected).toBeGreaterThan(30);
    expect(withSteps).toBeGreaterThan(30);
  });

  it('planId is a pure function of the plan and is independent of key order and session', () => {
    fc.assert(
      fc.property(
        arbPlan,
        fc.integer({ min: 0, max: 30 }),
        fc.integer({ min: 0, max: 30 }),
        (plan, n1, n2) => {
          const reordered = {
            steps: plan.steps.map((s) => ({ args: s.args, verb: s.verb })),
            summary: plan.summary,
          };
          const a = ok(session(n1, 1).call('propose_plan', { plan }))['planId'];
          const b = ok(session(n2, 2).call('propose_plan', { plan: reordered }))['planId'];
          expect(a).toBe(b);
          expect(a).toBe(planIdOf(plan));
          expect(a).toMatch(/^[0-9a-f]{12}$/);
        },
      ),
      { numRuns: 200, seed: 20261113 },
    );
  });

  it('handlers never throw on arbitrary JSON input', () => {
    const names = ['get_state', 'propose_plan', 'verify_plan', 'replay'];
    fc.assert(
      fc.property(fc.constantFrom(...names), fc.jsonValue(), (name, input) => {
        const { call } = session(0, 0);
        const out = call(name, input);
        expect(typeof out.ok).toBe('boolean');
      }),
      { numRuns: 300, seed: 20261113 },
    );
  });
});

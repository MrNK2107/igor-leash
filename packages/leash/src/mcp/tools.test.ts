import { describe, expect, it } from 'vitest';
import { makeCounterDomain, UNLUCKY_GRANT } from '../../test/fixtures/counter';
import { createSession, MAX_STORED_PLANS, planIdOf, canonicalJson } from './session';
import { createTools, TOOL_NAMES, type ToolOutput } from './tools';

function setup(n = 0) {
  const session = createSession(makeCounterDomain(), { initialState: () => ({ n }), seed: 7 });
  const tools = createTools<{ n: number }, { by: number }>();
  const call = (name: string, input: unknown): ToolOutput => {
    const tool = tools.find((t) => t.name === name);
    if (tool === undefined) throw new Error(`no tool ${name}`);
    return tool.run(session, input);
  };
  return { session, call };
}

function data(out: ToolOutput): Record<string, unknown> {
  if (!out.ok) throw new Error(`expected ok, got ${out.error.kind}: ${out.error.message}`);
  return out.data;
}

const add = (amount: number) => ({
  summary: `add ${amount}`,
  steps: [{ verb: 'add', args: { amount } }],
});

describe('tool list', () => {
  it('has exactly the four non-executing tools', () => {
    const names = createTools().map((t) => t.name);
    expect(names).toEqual(['get_state', 'propose_plan', 'verify_plan', 'replay']);
    expect([...TOOL_NAMES]).toEqual(names);
  });
});

describe('get_state', () => {
  it('returns the validated state, the catalog and the rule list', () => {
    const { call } = setup(5);
    const d = data(call('get_state', {}));
    expect(d['state']).toEqual({ n: 5 });
    expect(Object.keys((d['catalog'] as { verbs: object }).verbs)).toContain('add');
    expect(d['rules']).toEqual([
      { id: 'L1', description: 'counter never exceeds 50' },
      { id: 'L2', description: `landing on 13 needs the grant ${UNLUCKY_GRANT}` },
    ]);
  });

  it('errors when the state does not match stateSchema', () => {
    const session = createSession(makeCounterDomain(), {
      initialState: () => ({ n: 1.5 }),
      seed: 0,
    });
    const out = createTools<{ n: number }, { by: number }>()[0]!.run(session, {});
    expect(out).toMatchObject({ ok: false, error: { kind: 'invalid_state' } });
  });
});

describe('propose_plan', () => {
  it('compiles a valid plan and summarises its actions', () => {
    const { call } = setup();
    const d = data(call('propose_plan', { plan: add(7) }));
    expect(d).toMatchObject({ valid: true, actionCount: 1, violations: [] });
    expect(d['actions']).toEqual(['change the counter by 7']);
    expect(d['planId']).toMatch(/^[0-9a-f]{12}$/);
  });

  it('reports schema violations and no planId for an unknown verb', () => {
    const { call, session } = setup();
    const d = data(
      call('propose_plan', { plan: { summary: 'x', steps: [{ verb: 'launch', args: {} }] } }),
    );
    expect(d['valid']).toBe(false);
    expect(d['planId']).toBeNull();
    expect((d['violations'] as { rule: string }[])[0]?.rule).toBe('schema');
    expect(session.plans.size).toBe(0);
  });

  it('reports a hallucinated coordinate as a schema violation', () => {
    const { call } = setup();
    const d = data(
      call('propose_plan', {
        plan: { summary: 'x', steps: [{ verb: 'add', args: { amount: 3, x: 4 } }] },
      }),
    );
    expect(d['valid']).toBe(false);
    expect((d['violations'] as { rule: string; step: number }[])[0]).toMatchObject({
      rule: 'schema',
      step: 0,
    });
  });

  it('reports resolve violations from compile but still stores the plan', () => {
    const { call, session } = setup();
    const plan = {
      summary: 'reset spare',
      steps: [{ verb: 'reset', args: { who: { ref: 'spare' } } }],
    };
    const d = data(call('propose_plan', { plan }));
    expect(d).toMatchObject({ valid: false, actionCount: 0 });
    expect((d['violations'] as { rule: string }[])[0]?.rule).toBe('resolve');
    expect(session.plans.has(d['planId'] as string)).toBe(true);
  });

  it('turns a throwing compile into an error result, not an exception', () => {
    const { call } = setup();
    const out = call('propose_plan', {
      plan: { summary: 'x', steps: [{ verb: 'boom', args: {} }] },
    });
    expect(out).toMatchObject({ ok: false, error: { kind: 'internal' } });
  });

  it('gives equal plans equal ids regardless of key order', () => {
    const a = { summary: 's', steps: [{ verb: 'add', args: { amount: 1 } }] };
    const b = { steps: [{ args: { amount: 1 }, verb: 'add' }], summary: 's' };
    expect(planIdOf(a)).toBe(planIdOf(b));
    expect(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
    expect(planIdOf(add(1))).not.toBe(planIdOf(add(2)));
  });

  it('forgets the oldest plans beyond the limit', () => {
    const { call, session } = setup();
    const first = data(call('propose_plan', { plan: add(0) }))['planId'] as string;
    for (let i = 1; i <= MAX_STORED_PLANS; i++) {
      call('propose_plan', { plan: { summary: `p${i}`, steps: [] } });
    }
    expect(session.plans.size).toBe(MAX_STORED_PLANS);
    expect(session.plans.has(first)).toBe(false);
  });
});

describe('verify_plan', () => {
  it('approves a safe plan', () => {
    const { call } = setup();
    const id = data(call('propose_plan', { plan: add(7) }))['planId'];
    const d = data(call('verify_plan', { planId: id }));
    expect(d).toMatchObject({ status: 'approved', actionCount: 1 });
  });

  it('rejects an unsafe plan with rule id, message and step', () => {
    const { call } = setup(45);
    const id = data(call('propose_plan', { plan: add(10) }))['planId'];
    const d = data(call('verify_plan', { planId: id }));
    expect(d['status']).toBe('rejected');
    expect(d['violations']).toEqual([
      { rule: 'L1', message: 'Counter would reach 55, above the limit of 50.', step: 0 },
    ]);
  });

  it('errors on an unknown planId', () => {
    const { call } = setup();
    expect(call('verify_plan', { planId: 'abcdef012345' })).toMatchObject({
      ok: false,
      error: { kind: 'unknown_plan' },
    });
  });

  it('applies grants to that call only (req 11)', () => {
    const { call } = setup(10);
    const id = data(call('propose_plan', { plan: add(3) }))['planId'];
    expect(data(call('verify_plan', { planId: id, grants: [UNLUCKY_GRANT] }))['status']).toBe(
      'approved',
    );
    const again = data(call('verify_plan', { planId: id }));
    expect(again['status']).toBe('rejected');
    expect((again['violations'] as { rule: string }[])[0]?.rule).toBe('L2');
  });
});

describe('replay', () => {
  it('returns per-step states for an approved plan', () => {
    const { call } = setup(1);
    const plan = { summary: 'two adds', steps: [add(2).steps[0], add(3).steps[0]] };
    const id = data(call('propose_plan', { plan }))['planId'];
    call('verify_plan', { planId: id });
    const d = data(call('replay', { planId: id }));
    expect(d['stepCount']).toBe(2);
    expect((d['steps'] as { state: unknown }[]).map((s) => s.state)).toEqual([{ n: 3 }, { n: 6 }]);
  });

  it('errors, with no states, for a plan that was never verified', () => {
    const { call } = setup();
    const id = data(call('propose_plan', { plan: add(1) }))['planId'];
    const out = call('replay', { planId: id });
    expect(out).toMatchObject({ ok: false, error: { kind: 'not_approved' } });
    expect(JSON.stringify(out)).not.toContain('"steps"');
  });

  it('errors for a rejected plan and for an unknown one', () => {
    const { call } = setup(49);
    const id = data(call('propose_plan', { plan: add(5) }))['planId'];
    call('verify_plan', { planId: id });
    expect(call('replay', { planId: id })).toMatchObject({
      ok: false,
      error: { kind: 'not_approved' },
    });
    expect(call('replay', { planId: '000000000000' })).toMatchObject({
      ok: false,
      error: { kind: 'unknown_plan' },
    });
  });

  it('voids an earlier approval when a later verify (without grants) rejects', () => {
    const { call } = setup(10);
    const id = data(call('propose_plan', { plan: add(3) }))['planId'];
    call('verify_plan', { planId: id, grants: [UNLUCKY_GRANT] });
    expect(data(call('replay', { planId: id }))['stepCount']).toBe(1);
    call('verify_plan', { planId: id });
    expect(call('replay', { planId: id })).toMatchObject({
      ok: false,
      error: { kind: 'not_approved' },
    });
  });
});

describe('input validation (req 7)', () => {
  it.each([
    ['get_state', { extra: 1 }],
    ['propose_plan', {}],
    ['propose_plan', { plan: 'add 3' }],
    ['propose_plan', { plan: add(1), extra: true }],
    ['verify_plan', { planId: 'nope' }],
    ['verify_plan', { planId: 'abcdef012345', grants: [1] }],
    ['verify_plan', { planId: 'abcdef012345', grants: [''] }],
    ['replay', { planId: 42 }],
    ['replay', null],
  ])('%s with %j returns a readable error result', (name, input) => {
    const { call } = setup();
    const out = call(name, input);
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.error.kind).toBe('invalid_input');
      expect(out.error.message).toContain(name);
    }
  });
});

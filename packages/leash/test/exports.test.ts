import { describe, expect, it } from 'vitest';
import * as core from 'leash';
import * as llm from 'leash/llm';
import * as mcp from 'leash/mcp';
import * as pbt from 'leash/pbt';

describe('package exports map (task 9)', () => {
  it('resolves every subpath under tsc and at runtime', () => {
    expect(typeof llm).toBe('object');
    expect(typeof pbt).toBe('object');
    expect(typeof mcp).toBe('object');
  });

  it('"leash" exposes the public core API', () => {
    expect(Object.keys(core).sort()).toEqual(
      [
        'RESERVED_RULE_IDS',
        'createRng',
        'err',
        'execute',
        'ok',
        'perStep',
        'planSchemaFor',
        'replay',
        'verify',
      ].sort(),
    );
  });

  it('works end to end through the public entry point only', () => {
    const domain: core.Domain<{ n: number }, { by: number }> = {
      id: 'tiny',
      stateSchema: { parse: (x: unknown) => x as { n: number } } as never,
      actionSchema: { parse: (x: unknown) => x as { by: number } } as never,
      rules: [],
      catalog: () => ({ verbs: { inc: { description: 'inc', args: {} } }, entities: {} }),
      compile: () => core.ok([{ by: 1 }]),
      apply: (s, a) => ({ n: s.n + a.by }),
      describeAction: () => 'increment',
    };
    const v = core.verify(domain, { n: 0 }, { summary: 's', steps: [{ verb: 'inc', args: {} }] });
    expect(v.status).toBe('approved');
    if (v.status === 'approved')
      expect(core.execute(domain, { n: 0 }, v.verified)).toEqual({ n: 1 });
  });
});

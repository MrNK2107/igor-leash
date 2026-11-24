import { planSchemaFor, type Plan } from 'leash';
import { describe, expect, it } from 'vitest';
import { catalog } from './catalog';
import { compile } from './compile';
import { seedWorld } from './world';

const ref = (ref: string) => ({ ref });
const plan = (...steps: Plan['steps'][number][]): Plan => ({ summary: 'test', steps });

describe('catalog', () => {
  const c = catalog(seedWorld());

  it('lists the five verbs with typed arguments', () => {
    expect(Object.keys(c.verbs).sort()).toEqual(['delete', 'scale', 'snapshot', 'start', 'stop']);
    expect(c.verbs['scale']?.args).toEqual({
      group: { kind: 'ref', entity: 'group' },
      count: { kind: 'int', min: 1, max: 100 },
    });
    expect(c.verbs['delete']?.args).toEqual({
      resources: { kind: 'ref', entity: 'resource', many: true },
    });
  });

  it('names resources as kind:name with env, age and cost in the summary', () => {
    const resources = c.entities['resource'] ?? [];
    expect(resources).toHaveLength(14);
    const logs = resources.find((e) => e.name === 'bucket:old-logs-2023');
    expect(logs?.summary).toBe('bucket in staging, 700 days old, $60/month');
    expect(c.entities['group']?.map((e) => e.name)).toEqual([
      'instance-group:web-prod',
      'instance-group:api-prod',
      'instance-group:web-staging',
      'instance-group:api-staging',
      'instance-group:jobs-staging',
      'instance-group:sandbox-dev',
    ]);
  });

  it('shows dependents and leaves deleted resources out', () => {
    const w = seedWorld();
    expect(
      catalog(w).entities['resource']?.find((e) => e.name === 'bucket:staging-uploads')?.summary,
    ).toContain('used by instance-group:web-staging');
    w.resources.find((r) => r.name === 'old-logs-2023')!.status = 'deleted';
    expect(catalog(w).entities['resource']?.some((e) => e.name === 'bucket:old-logs-2023')).toBe(
      false,
    );
  });

  it('feeds planSchemaFor: unknown names and bare names fail', () => {
    const schema = planSchemaFor(c);
    const ok = plan({ verb: 'delete', args: { resources: [ref('bucket:old-logs-2023')] } });
    expect(schema.safeParse(ok).success).toBe(true);
    const bare = plan({ verb: 'delete', args: { resources: [ref('old-logs-2023')] } });
    expect(schema.safeParse(bare).success).toBe(false);
    const wrongKind = plan({ verb: 'scale', args: { group: ref('bucket:dev-scratch'), count: 2 } });
    expect(schema.safeParse(wrongKind).success).toBe(false);
  });
});

describe('compile', () => {
  const w = seedWorld();

  it('expands each step into one op per resource, in the given order', () => {
    const r = compile(
      plan(
        {
          verb: 'stop',
          args: { resources: [ref('instance-group:web-staging'), ref('database:reports-dev')] },
        },
        { verb: 'scale', args: { group: ref('instance-group:api-staging'), count: 3 } },
        { verb: 'snapshot', args: { resources: [ref('bucket:old-logs-2023')] } },
      ),
      w,
    );
    expect(r).toEqual({
      ok: true,
      value: [
        { op: 'stop', target: 'instance-group:web-staging' },
        { op: 'stop', target: 'database:reports-dev' },
        { op: 'scale', target: 'instance-group:api-staging', count: 3 },
        { op: 'snapshot', target: 'bucket:old-logs-2023' },
      ],
    });
  });

  it('keeps delete order, which C4 depends on', () => {
    const r = compile(
      plan({
        verb: 'delete',
        args: { resources: [ref('database:orders-staging'), ref('instance-group:api-staging')] },
      }),
      w,
    );
    expect(r.ok && r.value.map((o) => o.target)).toEqual([
      'database:orders-staging',
      'instance-group:api-staging',
    ]);
  });

  it('fails with rule resolve for an unknown name', () => {
    const r = compile(plan({ verb: 'delete', args: { resources: [ref('bucket:ghost')] } }), w);
    expect(r).toEqual({
      ok: false,
      error: [
        {
          rule: 'resolve',
          step: 0,
          subject: 'bucket:ghost',
          message: 'There is no resource called bucket ghost.',
        },
      ],
    });
  });

  it.each([-3, 0, 1.5, 101, Number.NaN])('fails with rule resolve for the count %s', (count) => {
    const r = compile(
      plan({ verb: 'scale', args: { group: ref('instance-group:web-staging'), count } }),
      w,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toHaveLength(1);
      expect(r.error[0]?.rule).toBe('resolve');
      expect(r.error[0]?.message).toContain('instance group web-staging');
      expect(r.error[0]?.message).toContain('whole number from 1 to 100');
    }
  });

  it('fails with resolve when scaling something that is not a group', () => {
    const r = compile(
      plan({ verb: 'scale', args: { group: ref('bucket:dev-scratch'), count: 2 } }),
      w,
    );
    expect(r.ok === false && r.error[0]?.message).toBe(
      'bucket dev-scratch is not an instance group.',
    );
  });

  it('fails with resolve when stopping or starting a bucket', () => {
    const r = compile(plan({ verb: 'stop', args: { resources: [ref('bucket:dev-scratch')] } }), w);
    expect(r.ok === false && r.error[0]?.message).toBe(
      'Bucket dev-scratch cannot be stopped; buckets can only be snapshotted or deleted.',
    );
  });

  it('fails with resolve when a step reuses something deleted earlier in the same plan', () => {
    const r = compile(
      plan(
        { verb: 'delete', args: { resources: [ref('bucket:dev-scratch')] } },
        { verb: 'snapshot', args: { resources: [ref('bucket:dev-scratch')] } },
      ),
      w,
    );
    expect(r.ok === false && r.error).toEqual([
      {
        rule: 'resolve',
        step: 1,
        subject: 'bucket:dev-scratch',
        message: 'bucket dev-scratch is already deleted, so it cannot be used again.',
      },
    ]);
  });

  it('reports every problem, not just the first', () => {
    const r = compile(
      plan(
        { verb: 'delete', args: { resources: [ref('bucket:ghost'), ref('bucket:phantom')] } },
        { verb: 'scale', args: { group: ref('instance-group:web-staging'), count: -1 } },
      ),
      w,
    );
    expect(r.ok === false && r.error.map((v) => v.step)).toEqual([0, 0, 1]);
  });

  it('refuses malformed arguments instead of guessing (defence in depth behind the schema)', () => {
    const bad = compile(
      { summary: 'x', steps: [{ verb: 'delete', args: { resources: 'bucket:dev-scratch' } }] },
      w,
    );
    expect(bad.ok).toBe(false);
    const unknownVerb = compile({ summary: 'x', steps: [{ verb: 'format', args: {} }] }, w);
    expect(unknownVerb.ok).toBe(false);
    const noGroup = compile({ summary: 'x', steps: [{ verb: 'scale', args: { count: 2 } }] }, w);
    expect(noGroup.ok).toBe(false);
  });

  it('compiles an empty plan to no ops', () => {
    expect(compile(plan(), w)).toEqual({ ok: true, value: [] });
  });
});

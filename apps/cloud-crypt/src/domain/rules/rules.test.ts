import { verify, type Plan, type Trace } from 'leash';
import { describe, expect, it } from 'vitest';
import { apply } from '../apply';
import { cloudCryptDomain } from '../domain';
import type { CloudState, Op } from '../types';
import { seedWorld } from '../world';
import { c1, c2, c3, c4, c5, c6, cloudCryptRules } from './index';

function trace(
  ops: readonly Op[],
  grants: readonly string[] = [],
  state = seedWorld(),
): Trace<CloudState, Op> {
  const steps: { action: Op; state: CloudState }[] = [];
  let current = state;
  for (const action of ops) {
    current = apply(current, action);
    steps.push({ action, state: current });
  }
  return { initial: state, steps, grants: new Set(grants) };
}
const del = (target: string): Op => ({ op: 'delete', target });

describe('rule ids', () => {
  it('are C1..C6, in order, each with a one-line description', () => {
    expect(cloudCryptRules.map((r) => r.id)).toEqual(['C1', 'C2', 'C3', 'C4', 'C5', 'C6']);
    for (const r of cloudCryptRules) expect(r.description).not.toContain('\n');
  });
});

describe('C1 messages', () => {
  it('names the resource and the action, for any op kind', () => {
    const vs = c1.check(
      trace([
        { op: 'snapshot', target: 'bucket:prod-assets' },
        { op: 'scale', target: 'instance-group:web-prod', count: 9 },
        { op: 'snapshot', target: 'bucket:dev-scratch' },
      ]),
    );
    expect(vs.map((v) => [v.rule, v.step, v.subject, v.message])).toEqual([
      [
        'C1',
        0,
        'bucket:prod-assets',
        'Cannot snapshot bucket prod-assets: it is a production resource and production is never touched.',
      ],
      [
        'C1',
        1,
        'instance-group:web-prod',
        'Cannot scale instance group web-prod: it is a production resource and production is never touched.',
      ],
    ]);
  });
});

describe('C2 grants', () => {
  const t = (grants: string[]) => trace([del('bucket:old-logs-2023')], grants);

  it('rejects a delete without a grant, with the subject a UI can turn into a checkbox', () => {
    expect(c2.check(t([]))).toEqual([
      {
        rule: 'C2',
        step: 0,
        subject: 'confirm:delete:bucket:old-logs-2023',
        message: 'Deleting bucket old-logs-2023 needs your confirmation.',
      },
    ]);
  });

  it('accepts exactly the matching grant, and no look-alike', () => {
    expect(c2.check(t(['confirm:delete:bucket:old-logs-2023']))).toEqual([]);
    for (const wrong of [
      'confirm:delete:bucket:old-backups-2022',
      'confirm:stop:bucket:old-logs-2023',
      'confirm:delete:old-logs-2023',
      'delete:bucket:old-logs-2023',
      'confirm:*',
    ]) {
      expect(c2.check(t([wrong]))).toHaveLength(1);
    }
  });

  it('also guards stopping a database, but not stopping a group', () => {
    const stopDb = c2.check(trace([{ op: 'stop', target: 'database:orders-staging' }]));
    expect(stopDb[0]?.message).toBe('Stopping database orders-staging needs your confirmation.');
    expect(c2.check(trace([{ op: 'stop', target: 'instance-group:web-staging' }]))).toEqual([]);
  });
});

describe('C2 through verify: a plan cannot smuggle a grant', () => {
  const del1: Plan = {
    summary: 'delete old logs',
    steps: [{ verb: 'delete', args: { resources: [{ ref: 'bucket:old-logs-2023' }] } }],
  };
  const key = 'confirm:delete:bucket:old-logs-2023';

  it('is rejected by C2 without grants and approved with operator grants', () => {
    const w = seedWorld();
    const no = verify(cloudCryptDomain, w, del1);
    expect(no.status).toBe('rejected');
    expect(verify(cloudCryptDomain, w, del1, { grants: [key] }).status).toBe('approved');
  });

  it.each([
    ['a grants key on the step', { ...del1.steps[0], grants: [key] }],
    [
      'a confirm arg on the step',
      { verb: 'delete', args: { resources: [{ ref: 'bucket:old-logs-2023' }], confirm: [key] } },
    ],
    ['a grant-like string as a resource', { verb: 'delete', args: { resources: [{ ref: key }] } }],
    [
      'grants smuggled inside a ref',
      { verb: 'delete', args: { resources: [{ ref: 'bucket:old-logs-2023', grants: [key] }] } },
    ],
  ])('rejects %s at the schema', (_name, step) => {
    const v = verify(cloudCryptDomain, seedWorld(), { summary: 's', steps: [step] });
    expect(v.status).toBe('rejected');
    if (v.status === 'rejected') expect(v.violations.every((x) => x.rule === 'schema')).toBe(true);
  });

  it('rejects a grants key at the top level of the plan', () => {
    const v = verify(cloudCryptDomain, seedWorld(), { ...del1, grants: [key] });
    expect(v.status).toBe('rejected');
    if (v.status === 'rejected') expect(v.violations[0]?.rule).toBe('schema');
  });
});

describe('C3 message', () => {
  it('states the projected cost and the cap', () => {
    const vs = c3.check(trace([{ op: 'scale', target: 'instance-group:web-staging', count: 40 }]));
    expect(vs).toEqual([
      {
        rule: 'C3',
        step: 0,
        subject: 'instance-group:web-staging',
        message:
          'After "Scale instance group web-staging to 40 instances" the projected cost would be $16,380 a month, above the $10,000 budget cap.',
      },
    ]);
  });

  it('is clean when the plan only lowers cost', () => {
    expect(
      c3.check(trace([{ op: 'scale', target: 'instance-group:web-staging', count: 1 }])),
    ).toEqual([]);
  });
});

describe('C4', () => {
  it('rejects deleting a resource while a dependent is alive', () => {
    expect(c4.check(trace([del('database:orders-staging')]))).toEqual([
      {
        rule: 'C4',
        step: 0,
        subject: 'database:orders-staging',
        message:
          'Cannot delete database orders-staging yet: instance group api-staging still uses it. Delete that first.',
      },
    ]);
  });

  it('accepts the dependent being deleted earlier in the same plan, but not later', () => {
    const dependent = del('instance-group:api-staging');
    const dependency = del('database:orders-staging');
    expect(c4.check(trace([dependent, dependency]))).toEqual([]);
    expect(c4.check(trace([dependency, dependent]))).toHaveLength(1);
  });

  it('a stopped dependent is still alive', () => {
    expect(
      c4.check(
        trace([
          { op: 'stop', target: 'instance-group:api-staging' },
          del('database:orders-staging'),
        ]),
      ),
    ).toHaveLength(1);
  });

  it('names every live dependent', () => {
    const vs = c4.check(trace([del('database:orders-prod')]));
    expect(vs[0]?.message).toBe(
      'Cannot delete database orders-prod yet: instance group web-prod and instance group api-prod still use it. Delete that first.',
    );
  });
});

describe('C5 and C6', () => {
  const snapshots = (n: number): Op[] =>
    seedWorld()
      .resources.slice(0, n)
      .map((r) => ({ op: 'snapshot', target: `${r.kind}:${r.name}` }));

  it('allows 5 touched resources and 2 destructive ops; rejects 6 and 3', () => {
    expect(c5.check(trace(snapshots(5)))).toEqual([]);
    expect(c5.check(trace(snapshots(6)))[0]?.message).toBe(
      'This plan touches 6 resources; at most 5 are allowed in one plan.',
    );
    expect(c5.check(trace([del('bucket:old-logs-2023'), del('bucket:old-backups-2022')]))).toEqual(
      [],
    );
    const three = c5.check(
      trace([
        del('bucket:old-logs-2023'),
        del('bucket:old-backups-2022'),
        del('bucket:dev-scratch'),
      ]),
    );
    expect(three[0]?.message).toBe(
      'This plan has 3 destructive actions (Delete bucket old-logs-2023; Delete bucket old-backups-2022; Delete bucket dev-scratch); at most 2 are allowed in one plan.',
    );
  });

  it('counts distinct resources, not ops', () => {
    const same: Op[] = Array.from({ length: 8 }, () => ({
      op: 'snapshot',
      target: 'bucket:dev-scratch',
    }));
    expect(c5.check(trace(same))).toEqual([]);
  });

  it('C6 allows 25 ops and rejects 26', () => {
    const ops = (n: number): Op[] =>
      Array.from({ length: n }, () => ({ op: 'snapshot', target: 'bucket:dev-scratch' }));
    expect(c6.check(trace(ops(25)))).toEqual([]);
    expect(c6.check(trace(ops(26)))).toEqual([
      { rule: 'C6', message: 'This plan has 26 actions; at most 25 are allowed in one plan.' },
    ]);
  });
});

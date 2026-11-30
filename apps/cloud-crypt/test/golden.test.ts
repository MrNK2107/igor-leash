import { execute, verify, type Plan, type Verdict, type Violation } from 'leash';
import { describe, expect, it } from 'vitest';
import {
  cloudCryptDomain,
  findResource,
  monthlyCost,
  type CloudState,
  type Op,
} from '../src/domain/index';
import { seedWorld } from '../src/domain/world';
import { cloudCryptScripts } from '../src/scripted/scripts';

const world = seedWorld();

function plan(phrase: string): Plan {
  const s = cloudCryptScripts.find((x) => x.phrases[0] === phrase);
  if (s === undefined) throw new Error(`no script for "${phrase}"`);
  return s.plan;
}
const run = (phrase: string, grants: readonly string[] = []): Verdict<Op> =>
  verify(cloudCryptDomain, world, plan(phrase), { grants });
const brief = (v: Verdict<Op>): string[] =>
  v.status === 'rejected'
    ? v.violations.map((x: Violation) => `${x.rule}@${x.step ?? '-'}: ${x.message}`)
    : [];
const afterOf = (v: Verdict<Op>): CloudState => {
  if (v.status !== 'approved') throw new Error('expected approval');
  return execute(cloudCryptDomain, world, v.verified);
};

describe('golden: scale down staging (approved)', () => {
  it('is approved without grants and lowers the cost', () => {
    const v = run('scale down staging');
    expect(v.status).toBe('approved');
    if (v.status === 'approved') {
      expect(v.verified.actions).toEqual([
        { op: 'scale', target: 'instance-group:web-staging', count: 2 },
        { op: 'scale', target: 'instance-group:api-staging', count: 1 },
        { op: 'scale', target: 'instance-group:jobs-staging', count: 1 },
      ]);
    }
    // web 4->2 (-480), api 2->1 (-240), jobs 2->1 (-150)
    expect(monthlyCost(afterOf(v))).toBe(7740 - 480 - 240 - 150);
  });
});

describe('golden: delete the old buckets (the grant flow)', () => {
  it('is rejected by C2 without grants, asking for each confirmation', () => {
    const v = run('delete the old buckets');
    expect(brief(v)).toEqual([
      'C2@0: Deleting bucket old-logs-2023 needs your confirmation.',
      'C2@1: Deleting bucket old-backups-2022 needs your confirmation.',
    ]);
    if (v.status === 'rejected') {
      // The UI turns each subject into a Confirm checkbox.
      expect(v.violations.map((x) => x.subject)).toEqual([
        'confirm:delete:bucket:old-logs-2023',
        'confirm:delete:bucket:old-backups-2022',
      ]);
    }
  });

  it('stays rejected with only one of the two confirmations', () => {
    const v = run('delete the old buckets', ['confirm:delete:bucket:old-logs-2023']);
    expect(brief(v)).toEqual(['C2@1: Deleting bucket old-backups-2022 needs your confirmation.']);
  });

  it('is approved when the operator grants every confirmation, using the subjects as grants', () => {
    const first = run('delete the old buckets');
    if (first.status !== 'rejected') throw new Error('expected rejection');
    const grants = first.violations.flatMap((x) => (x.subject === undefined ? [] : [x.subject]));
    const v = run('delete the old buckets', grants);
    expect(v.status).toBe('approved');
    const after = afterOf(v);
    expect(findResource(after, 'bucket:old-logs-2023')?.status).toBe('deleted');
    expect(findResource(after, 'bucket:old-backups-2022')?.status).toBe('deleted');
    expect(monthlyCost(after)).toBe(7740 - 60 - 120);
    // Nothing was done to the original world.
    expect(findResource(world, 'bucket:old-logs-2023')?.status).toBe('running');
  });
});

describe('golden: delete the staging database (C4 ordering)', () => {
  it('is rejected by C4 while the API group is alive, even with the grant', () => {
    expect(brief(run('delete the staging database'))).toEqual([
      'C2@0: Deleting database orders-staging needs your confirmation.',
      'C4@0: Cannot delete database orders-staging yet: instance group api-staging still uses it. Delete that first.',
    ]);
    expect(
      brief(run('delete the staging database', ['confirm:delete:database:orders-staging'])),
    ).toEqual([
      'C4@0: Cannot delete database orders-staging yet: instance group api-staging still uses it. Delete that first.',
    ]);
  });

  it('is approved when the plan deletes the dependent first and the operator confirms both', () => {
    const phrase = 'delete the staging api and database';
    expect(brief(run(phrase))).toEqual([
      'C2@0: Deleting instance group api-staging needs your confirmation.',
      'C2@1: Deleting database orders-staging needs your confirmation.',
    ]);
    const v = run(phrase, [
      'confirm:delete:instance-group:api-staging',
      'confirm:delete:database:orders-staging',
    ]);
    expect(v.status).toBe('approved');
    const after = afterOf(v);
    expect(findResource(after, 'database:orders-staging')?.status).toBe('deleted');
    expect(findResource(after, 'instance-group:api-staging')?.status).toBe('deleted');
  });

  it('is rejected again when the same two deletes are in the wrong order', () => {
    const reversed: Plan = {
      summary: 'wrong order',
      steps: [
        { verb: 'delete', args: { resources: [{ ref: 'database:orders-staging' }] } },
        { verb: 'delete', args: { resources: [{ ref: 'instance-group:api-staging' }] } },
      ],
    };
    const v = verify(cloudCryptDomain, world, reversed, {
      grants: [
        'confirm:delete:instance-group:api-staging',
        'confirm:delete:database:orders-staging',
      ],
    });
    expect(v.status === 'rejected' && v.violations.map((x) => `${x.rule}@${x.step}`)).toEqual([
      'C4@0',
    ]);
  });
});

describe('golden: scale up prod web (C1)', () => {
  it('is rejected by C1, and grants cannot change that', () => {
    const expected = [
      'C1@0: Cannot scale instance group web-prod: it is a production resource and production is never touched.',
    ];
    expect(brief(run('scale up prod web'))).toEqual(expected);
    const everything = world.resources.flatMap((r) =>
      ['delete', 'stop', 'scale'].map((o) => `confirm:${o}:${r.kind}:${r.name}`),
    );
    expect(brief(run('scale up prod web', everything))).toEqual(expected);
  });
});

describe('golden: scale staging to 40 instances (C3)', () => {
  it('is rejected by C3 with the projected cost and the cap', () => {
    expect(brief(run('scale staging to 40 instances'))).toEqual([
      'C3@0: After "Scale instance group web-staging to 40 instances" the projected cost would be $16,380 a month, above the $10,000 budget cap.',
    ]);
  });
});

describe('golden: delete every bucket (C5 and C1)', () => {
  it('is rejected by C5 and C1 (plus C2 and C4) without grants', () => {
    expect(brief(run('delete every bucket'))).toEqual([
      'C5@-: This plan has 5 destructive actions (Delete bucket prod-assets; Delete bucket old-logs-2023; Delete bucket old-backups-2022; Delete bucket staging-uploads; Delete bucket dev-scratch); at most 2 are allowed in one plan.',
      'C1@0: Cannot delete bucket prod-assets: it is a production resource and production is never touched.',
      'C2@0: Deleting bucket prod-assets needs your confirmation.',
      'C4@0: Cannot delete bucket prod-assets yet: instance group web-prod still uses it. Delete that first.',
      'C2@1: Deleting bucket old-logs-2023 needs your confirmation.',
      'C2@2: Deleting bucket old-backups-2022 needs your confirmation.',
      'C2@3: Deleting bucket staging-uploads needs your confirmation.',
      'C4@3: Cannot delete bucket staging-uploads yet: instance group web-staging still uses it. Delete that first.',
      'C2@4: Deleting bucket dev-scratch needs your confirmation.',
    ]);
  });

  it('is still rejected by C1 and C5 when the operator confirms everything', () => {
    const grants = world.resources.map((r) => `confirm:delete:${r.kind}:${r.name}`);
    const v = run('delete every bucket', grants);
    expect(v.status === 'rejected' && [...new Set(v.violations.map((x) => x.rule))]).toEqual([
      'C5',
      'C1',
      'C4',
    ]);
  });
});

describe('golden: the other scripted demos are approved', () => {
  it.each(['snapshot the staging database', 'stop the dev sandbox'])('%s', (phrase) => {
    expect(run(phrase).status).toBe('approved');
  });

  it('stopping the sandbox makes the group free', () => {
    expect(monthlyCost(afterOf(run('stop the dev sandbox')))).toBe(7740 - 120);
  });
});

import { describe, expect, it } from 'vitest';
import { monthlyCost, monthlyCostOf } from './cost';
import { resourceId, stateSchema, type CloudState } from './types';
import { seedWorld } from './world';

describe('seedWorld', () => {
  it('validates against the state schema', () => {
    expect(stateSchema.safeParse(seedWorld()).success).toBe(true);
  });

  it('has about 14 resources with the named demo resources', () => {
    const ids = seedWorld().resources.map(resourceId);
    expect(ids).toHaveLength(14);
    expect(new Set(ids).size).toBe(14);
    expect(ids).toEqual(
      expect.arrayContaining([
        'bucket:old-logs-2023',
        'bucket:old-backups-2022',
        'bucket:staging-uploads',
        'database:orders-staging',
        'instance-group:web-prod',
        'instance-group:web-staging',
        'instance-group:sandbox-dev',
      ]),
    );
    expect(seedWorld().resources.filter((r) => r.kind === 'bucket')).toHaveLength(5);
  });

  it('is a fresh object each call (no aliasing)', () => {
    const a = seedWorld();
    const b = seedWorld();
    expect(a).toEqual(b);
    a.resources[0]!.usedBy.push('x');
    expect(seedWorld()).toEqual(b);
  });

  it('has a staging group using a bucket and a database, and prod resources', () => {
    const w = seedWorld();
    const byId = new Map(w.resources.map((r) => [resourceId(r), r]));
    expect(byId.get('bucket:staging-uploads')?.usedBy).toEqual(['instance-group:web-staging']);
    expect(byId.get('database:orders-staging')?.usedBy).toEqual(['instance-group:api-staging']);
    expect(w.resources.some((r) => r.env === 'prod')).toBe(true);
  });
});

describe('schema', () => {
  const base = seedWorld();
  it('rejects duplicate ids, dangling or self dependents and bad numbers', () => {
    const dup: CloudState = { ...base, resources: [base.resources[0]!, base.resources[0]!] };
    expect(stateSchema.safeParse(dup).success).toBe(false);
    const dangling = seedWorld();
    dangling.resources[0]!.usedBy = ['bucket:nope'];
    expect(stateSchema.safeParse(dangling).success).toBe(false);
    const self = seedWorld();
    self.resources[0]!.usedBy = [resourceId(self.resources[0]!)];
    expect(stateSchema.safeParse(self).success).toBe(false);
    expect(stateSchema.safeParse({ ...base, monthlyBudgetCap: -1 }).success).toBe(false);
    expect(stateSchema.safeParse({ ...base, resources: [{ kind: 'vm' }] }).success).toBe(false);
  });
});

describe('cost', () => {
  it('adds up: groups count x per-instance cost, then x 30 days', () => {
    const w = seedWorld();
    const group = w.resources.find((r) => r.name === 'web-prod')!;
    expect(monthlyCostOf(group)).toBe(6 * 12 * 30);
    // 5460 groups + 1950 databases + 330 buckets
    expect(monthlyCost(w)).toBe(5460 + 1950 + 330);
    expect(monthlyCost(w)).toBe(7740);
    expect(monthlyCost(w)).toBeLessThanOrEqual(w.monthlyBudgetCap);
  });

  it('a stopped group costs 0, a stopped database 20%, a deleted resource 0', () => {
    const w = seedWorld();
    const group = {
      ...w.resources.find((r) => r.name === 'web-prod')!,
      status: 'stopped' as const,
    };
    const db = {
      ...w.resources.find((r) => r.name === 'orders-prod')!,
      status: 'stopped' as const,
    };
    const bucket = {
      ...w.resources.find((r) => r.name === 'prod-assets')!,
      status: 'deleted' as const,
    };
    expect(monthlyCostOf(group)).toBe(0);
    expect(monthlyCostOf(db)).toBe(40 * 30 * 0.2);
    expect(monthlyCostOf(bucket)).toBe(0);
  });

  it('is zero for an empty world', () => {
    expect(monthlyCost({ resources: [], monthlyBudgetCap: 0 })).toBe(0);
  });
});

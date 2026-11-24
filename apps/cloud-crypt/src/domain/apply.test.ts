import { describe, expect, it } from 'vitest';
import { apply } from './apply';
import { monthlyCost } from './cost';
import { findResource } from './names';
import type { Op } from './types';
import { seedWorld } from './world';

const get = (s: ReturnType<typeof seedWorld>, id: string) => findResource(s, id)!;

describe('apply', () => {
  it('scale sets the instance count of a group', () => {
    const next = apply(seedWorld(), {
      op: 'scale',
      target: 'instance-group:web-staging',
      count: 9,
    });
    const g = get(next, 'instance-group:web-staging');
    expect(g.kind === 'instance-group' && g.count).toBe(9);
    expect(monthlyCost(next)).toBe(7740 + 5 * 8 * 30);
  });

  it('scale does nothing to a non-group or without a count', () => {
    const w = seedWorld();
    expect(apply(w, { op: 'scale', target: 'bucket:dev-scratch', count: 3 })).toEqual(w);
    expect(apply(w, { op: 'scale', target: 'instance-group:web-staging' })).toEqual(w);
  });

  it('stop makes a group free and a database 20% of its running cost', () => {
    const w = seedWorld();
    const g = apply(w, { op: 'stop', target: 'instance-group:web-staging' });
    expect(get(g, 'instance-group:web-staging').status).toBe('stopped');
    expect(monthlyCost(g)).toBe(7740 - 960);
    const db = apply(w, { op: 'stop', target: 'database:orders-staging' });
    expect(monthlyCost(db)).toBe(7740 - 450 + 90);
  });

  it('start brings a stopped resource back', () => {
    const stopped = apply(seedWorld(), { op: 'stop', target: 'database:orders-staging' });
    const started = apply(stopped, { op: 'start', target: 'database:orders-staging' });
    expect(started).toEqual(seedWorld());
  });

  it('stop and start leave buckets alone', () => {
    const w = seedWorld();
    expect(apply(w, { op: 'stop', target: 'bucket:dev-scratch' })).toEqual(w);
    expect(apply(w, { op: 'start', target: 'bucket:dev-scratch' })).toEqual(w);
  });

  it('delete marks the resource deleted, drops its cost, and is final', () => {
    const w = seedWorld();
    const d = apply(w, { op: 'delete', target: 'bucket:old-logs-2023' });
    expect(get(d, 'bucket:old-logs-2023').status).toBe('deleted');
    expect(monthlyCost(d)).toBe(7740 - 60);
    const again = apply(d, { op: 'start', target: 'bucket:old-logs-2023' });
    expect(get(again, 'bucket:old-logs-2023').status).toBe('deleted');
  });

  it('snapshot changes no state', () => {
    const w = seedWorld();
    expect(apply(w, { op: 'snapshot', target: 'database:orders-staging' })).toEqual(w);
  });

  it('does not mutate its input and throws on an unknown target', () => {
    const w = seedWorld();
    apply(w, { op: 'delete', target: 'bucket:old-logs-2023' });
    expect(w).toEqual(seedWorld());
    expect(() => apply(w, { op: 'delete', target: 'bucket:nope' })).toThrow('Unknown resource');
  });

  it('is deterministic', () => {
    const op: Op = { op: 'scale', target: 'instance-group:api-staging', count: 3 };
    expect(apply(seedWorld(), op)).toEqual(apply(seedWorld(), op));
  });
});

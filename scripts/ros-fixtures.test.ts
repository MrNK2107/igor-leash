import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as leash from 'leash';
import * as api from '../apps/igor/src/world';
import * as dom from '../apps/igor/src/domain';
import * as scripts from '../apps/igor/src/scripted/scripts';
// @ts-expect-error -- plain ESM script without types (scripts/ros-fixtures.mjs)
import { LEASH_OFF_PLAN, leashOffPlan } from './ros-fixtures.mjs';

// The DEMO ONLY cold-open plan (igor-amr task 21): a raw plan that the leash-off launch drives
// with no gate, no monitor and no collision monitor. Leash itself must reject it under S1, so
// the video shows exactly what the leash prevents.
describe('leash-off cold-open plan', () => {
  const committed = JSON.parse(readFileSync(LEASH_OFF_PLAN as string, 'utf8')) as {
    demoOnly: string;
    leashVerdict: { status: string; rules: string[] };
    ticks: unknown[];
  };
  const fresh = leashOffPlan(leash, api, dom, scripts) as {
    file: unknown;
    verdict: leash.Verdict<dom.Tick>;
    state: dom.WarehouseState;
    ticks: dom.Tick[];
  };

  it('is the committed file, byte for byte in content', () => {
    expect(committed).toEqual(fresh.file);
    expect(committed.demoOnly).toContain('LEASH OFF');
  });

  it('is rejected by Leash with S1', () => {
    expect(fresh.verdict.status).toBe('rejected');
    const rules = fresh.verdict.status === 'rejected' ? fresh.verdict.violations : [];
    expect(rules.map((v) => v.rule)).toContain('S1');
    expect(committed.leashVerdict).toEqual({ status: 'rejected', rules: ['S1'] });
  });

  it('really drives a robot into a no-go cell (S1 on its own trace)', () => {
    let state = fresh.state;
    const steps = fresh.ticks.map((action) => {
      state = dom.igorDomain.apply(state, action);
      return { action, state };
    });
    const found = dom.s1.check({ initial: fresh.state, steps, grants: new Set<string>() });
    expect(found.length).toBeGreaterThan(0);
    expect(found[0]?.message).toContain('dock edge');
  });
});

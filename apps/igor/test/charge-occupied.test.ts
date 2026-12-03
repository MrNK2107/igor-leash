import { verify, type Plan } from 'leash';
import { describe, expect, it } from 'vitest';
import { compile } from '../src/domain/compile';
import { igorDomain } from '../src/domain/domain';
import { classicState as initialWorld } from './fixtures/classic';
import { createRng } from 'leash';
import { worldWith } from './helpers';

const ref = (name: string) => ({ ref: name });
const plan = (...steps: Plan['steps'][number][]): Plan => ({ summary: 'test', steps });
const charge = (...robots: string[]) => ({
  verb: 'charge',
  args: { robots: robots.map(ref) },
});

describe('charging with an occupied charger', () => {
  it('sends robot 1 to charger-2 when robot 4 is parked on charger-1', () => {
    const p = plan(
      { verb: 'move_robots', args: { robots: [ref('robot-4')], to: ref('charger-1') } },
      charge('robot-1'),
    );
    const v = verify(igorDomain, initialWorld(1), p);
    expect(v.status).toBe('approved');
  });

  it('plans around a charger occupied from tick 0', () => {
    const state = worldWith({ 'robot-4': { cell: { x: 0, y: 0 } } });
    const r = compile(plan(charge('robot-1')), state, { rng: createRng(1), grants: new Set() });
    expect(r.ok).toBe(true);
  });

  it('names the occupied charger when too many robots want to charge', () => {
    const state = worldWith({ 'robot-4': { cell: { x: 0, y: 0 } } });
    const r = compile(plan(charge('robot-1', 'robot-2')), state, {
      rng: createRng(1),
      grants: new Set(),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error[0]?.message).toContain('occupied');
  });
});

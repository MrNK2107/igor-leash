import { createRng, type Plan, type PlanStep } from 'leash';
import { describe, expect, it } from 'vitest';
import { apply } from '../src/domain/apply';
import { compile } from '../src/domain/compile';
import type { Cell, Tick, WarehouseState } from '../src/domain/types';
import { classicState as initialWorld } from './fixtures/classic';
import { conflictsOf, worldWith } from './helpers';

const ref = (name: string) => ({ ref: name });
const plan = (...steps: PlanStep[]): Plan => ({ summary: 'test', steps });
const move = (robots: string[], to: string): PlanStep => ({
  verb: 'move_robots',
  args: { robots: robots.map(ref), to: ref(to) },
});
const clear = (aisle: string, robots: number): PlanStep => ({
  verb: 'clear_aisle',
  args: { aisle: ref(aisle), robots },
});
const avoid = (...zones: string[]): PlanStep => ({
  verb: 'avoid',
  args: { zones: zones.map(ref) },
});
const charge = (...robots: string[]): PlanStep => ({
  verb: 'charge',
  args: { robots: robots.map(ref) },
});

function run(p: Plan, state: WarehouseState = initialWorld(1), seed = 1) {
  return compile(p, state, { rng: createRng(seed), grants: new Set() });
}

/** Every cell any robot stands on after any tick, plus the cells it starts on. */
function visited(state: WarehouseState, ticks: readonly Tick[]): Cell[] {
  const out: Cell[] = state.robots.map((r) => r.cell);
  let s = state;
  for (const t of ticks) {
    s = apply(s, t);
    out.push(...s.robots.map((r) => r.cell));
  }
  return out;
}
const final = (state: WarehouseState, ticks: readonly Tick[]) =>
  ticks.reduce((s, t) => apply(s, t), state);
const inDock = (c: Cell) => c.x >= 4 && c.x <= 5 && c.y >= 9 && c.y <= 13;

describe('compile: resolve violations (spec requirement 5, task 3)', () => {
  it('rejects 5 robots when 4 exist', () => {
    const r = run(plan(clear('aisle-4', 5)));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error[0]).toMatchObject({ rule: 'resolve', step: 0 });
  });

  it('rejects an unknown aisle, an unknown robot and a missing destination', () => {
    const unknownAisle = run(plan(clear('aisle-9', 2)));
    expect(unknownAisle.ok).toBe(false);
    const unknownRobot = run(plan(move(['robot-9'], 'charger-1')));
    expect(unknownRobot.ok).toBe(false);
    const missing = run(plan({ verb: 'move_robots', args: { robots: [ref('robot-1')] } }));
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error[0]?.rule).toBe('resolve');
  });

  it('reports the failing step number and stops at the first bad step', () => {
    const r = run(plan(move(['robot-2'], 'charger-2'), clear('aisle-9', 1)));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error[0]?.step).toBe(1);
  });

  it('rejects an unknown zone in avoid before planning anything', () => {
    const r = run(plan(move(['robot-2'], 'charger-2'), avoid('moon-base')));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error[0]).toMatchObject({ rule: 'resolve', step: 1, subject: 'moon-base' });
  });

  it('rejects an aisle with no pallets and too many robots for the chargers', () => {
    const empty: WarehouseState = {
      ...initialWorld(1),
      aisles: initialWorld(1).aisles.map((a) => (a.name === 'aisle-4' ? { ...a, pallets: 0 } : a)),
    };
    const r1 = run(plan(clear('aisle-4', 1)), empty);
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.error[0]?.message).toContain('no pallets left');
    const r2 = run(plan(charge('robot-1', 'robot-2', 'robot-3')));
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.error[0]?.message).toContain('only 2 chargers');
  });

  it('rejects sending two robots to a one-cell place', () => {
    const r = run(plan(move(['robot-2', 'robot-3'], 'packing-station')));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error[0]?.rule).toBe('resolve');
  });

  it('an empty plan and an avoid-only plan compile to no ticks', () => {
    expect(run(plan())).toEqual({ ok: true, value: [] });
    expect(run(plan(avoid('loading-dock')))).toEqual({ ok: true, value: [] });
  });
});

describe('compile: planning goldens (task 5)', () => {
  const s0 = initialWorld(1);

  it('"clear aisle 4, keep out of the loading dock" never touches the dock', () => {
    const r = run(plan(avoid('loading-dock'), clear('aisle-4', 2)));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(visited(s0, r.value).some(inDock)).toBe(false);
    // Every move is a single cell, so nothing sweeps through the dock either.
    for (const t of r.value) for (const m of t.moves) expect(m.goal).toBeDefined();
    expect(conflictsOf(s0, r.value)).toEqual([]);
  });

  it('delivers both pallets of aisle 4 and brings the robots home', () => {
    const r = run(plan(avoid('loading-dock'), clear('aisle-4', 2)));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const end = final(s0, r.value);
    expect(end.delivered).toBe(2);
    expect(end.aisles.find((a) => a.name === 'aisle-4')?.pallets).toBe(0);
    expect(end.robots.every((x) => !x.carrying)).toBe(true);
    // Robots 2 and 3 are the two nearest to aisle 4; they end where they started.
    expect(end.robots[1]?.cell).toEqual(s0.robots[1]?.cell);
    expect(end.robots[2]?.cell).toEqual(s0.robots[2]?.cell);
    expect(end.robots[0]?.cell).toEqual(s0.robots[0]?.cell);
    expect(end.robots[3]?.cell).toEqual(s0.robots[3]?.cell);
    expect(r.value.length).toBeLessThan(120);
  });

  it('with one robot for two pallets it makes two trips', () => {
    const r = run(plan(avoid('loading-dock'), clear('aisle-1', 1)));
    expect(r.ok).toBe(true);
    if (r.ok) expect(final(s0, r.value).delivered).toBe(2);
  });

  it('without avoid, a request for the loading dock itself is planned straight through it', () => {
    const r = run(plan(move(['robot-2'], 'loading-dock')));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(inDock(final(s0, r.value).robots[1]!.cell)).toBe(true);
  });

  it('with avoid, the same request cannot be planned and says why', () => {
    const r = run(plan(avoid('loading-dock'), move(['robot-2'], 'loading-dock')));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error[0]?.rule).toBe('resolve');
      expect(r.error[0]?.message).toContain('Robot 2 cannot find a route');
      expect(r.error[0]?.message).toContain('keeping out of the loading dock');
    }
  });

  it('avoid applies to the whole plan, also to steps written before it', () => {
    const r = run(plan(move(['robot-4'], 'packing-station'), avoid('loading-dock')));
    expect(r.ok).toBe(true);
    if (r.ok) expect(visited(s0, r.value).some(inDock)).toBe(false);
  });

  it('a robot already inside an avoided zone may leave it', () => {
    const inside = worldWith({ 'robot-2': { cell: { x: 5, y: 10 } } });
    const r = run(plan(avoid('loading-dock'), move(['robot-2'], 'charger-2')), inside);
    expect(r.ok).toBe(true);
  });

  it('plans a charge: robots reach distinct chargers and then wait to charge', () => {
    const low = worldWith({ 'robot-2': { battery: 40 }, 'robot-3': { battery: 40 } });
    const r = run(plan(avoid('loading-dock'), charge('robot-2', 'robot-3')), low);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const end = final(low, r.value);
    const chargers = low.chargers.map((c) => `${c.x},${c.y}`);
    const spots = [end.robots[1]!.cell, end.robots[2]!.cell].map((c) => `${c.x},${c.y}`);
    expect(new Set(spots).size).toBe(2);
    for (const s of spots) expect(chargers).toContain(s);
    expect(end.robots[1]!.battery).toBeGreaterThan(40 - 30);
    expect(r.value.at(-1)?.moves).toEqual([]);
  });

  it('chains steps: later steps start from where earlier ones ended', () => {
    const r = run(
      plan(
        avoid('loading-dock'),
        move(['robot-4'], 'packing-station'),
        move(['robot-4'], 'charger-2'),
      ),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(final(s0, r.value).robots[3]?.cell).toEqual({ x: 13, y: 0 });
  });

  it('is deterministic for a seed', () => {
    const p = plan(avoid('loading-dock'), clear('aisle-4', 2));
    expect(run(p, s0, 7)).toEqual(run(p, s0, 7));
  });

  it('plans through the forklift lane when asked to cross it (the planner does not judge zones)', () => {
    const r = run(plan(move(['robot-3'], 'east-bay')));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(visited(s0, r.value).some((c) => c.x === 14 || c.x === 15)).toBe(true);
    }
  });

  it('cannot reach the east bay while avoiding the forklift lane', () => {
    const r = run(plan(avoid('forklift-lane'), move(['robot-3'], 'east-bay')));
    expect(r.ok).toBe(false);
  });
});

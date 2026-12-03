import { describe, expect, it } from 'vitest';
import { apply, describeTick } from '../src/domain/apply';
import type { Robot, Tick, WarehouseState } from '../src/domain/types';
import { classicState as initialWorld } from './fixtures/classic';

function withRobot(state: WarehouseState, id: string, patch: Partial<Robot>): WarehouseState {
  return { ...state, robots: state.robots.map((r) => (r.id === id ? { ...r, ...patch } : r)) };
}
const robot = (s: WarehouseState, id: string): Robot => s.robots.find((r) => r.id === id)!;
const tick = (...moves: Tick['moves']): Tick => ({ moves });

describe('apply: movement and battery', () => {
  const s0 = initialWorld(1);

  it('moves a listed robot and leaves unlisted robots where they are', () => {
    const s1 = apply(s0, tick({ robot: 'robot-2', to: { x: 8, y: 9 } }));
    expect(robot(s1, 'robot-2').cell).toEqual({ x: 8, y: 9 });
    expect(robot(s1, 'robot-3').cell).toEqual(robot(s0, 'robot-3').cell);
    expect(s1.tick).toBe(1);
  });

  it('spends 1 battery per cell moved, also for long jumps', () => {
    const s1 = apply(s0, tick({ robot: 'robot-2', to: { x: 8, y: 9 } }));
    expect(robot(s1, 'robot-2').battery).toBe(99);
    const s2 = apply(s0, tick({ robot: 'robot-2', to: { x: 6, y: 8 } }));
    expect(robot(s2, 'robot-2').battery).toBe(96);
  });

  it('never lets the battery go below zero', () => {
    const s = withRobot(s0, 'robot-2', { battery: 1 });
    expect(robot(apply(s, tick({ robot: 'robot-2', to: { x: 8, y: 7 } })), 'robot-2').battery).toBe(
      0,
    );
  });

  it('treats a move onto the robot own cell as waiting', () => {
    const s1 = apply(s0, tick({ robot: 'robot-2', to: { x: 8, y: 10 } }));
    expect(robot(s1, 'robot-2').battery).toBe(100);
  });

  it('does not move robots by reference: later changes to the action do not leak in', () => {
    const t = tick({ robot: 'robot-2', to: { x: 8, y: 9 } });
    const s1 = apply(s0, t);
    t.moves[0]!.to.x = 0;
    expect(robot(s1, 'robot-2').cell).toEqual({ x: 8, y: 9 });
  });

  it('throws on an unknown robot or two moves for one robot', () => {
    expect(() =>
      apply(
        s0,
        tick({ robot: 'robot-3', to: { x: 1, y: 1 } }, { robot: 'robot-3', to: { x: 2, y: 2 } }),
      ),
    ).toThrow(/two moves/);
    const few = { ...s0, robots: s0.robots.slice(0, 2) };
    expect(() => apply(few, tick({ robot: 'robot-4', to: { x: 1, y: 1 } }))).toThrow(/no robot/);
  });
});

describe('apply: charging', () => {
  const s0 = initialWorld(1);

  it('adds 5 battery per tick to a waiting robot on a charger, capped at 100', () => {
    const s = withRobot(s0, 'robot-1', { cell: { x: 0, y: 0 }, battery: 50 });
    const s1 = apply(s, tick());
    expect(robot(s1, 'robot-1').battery).toBe(55);
    const full = withRobot(s0, 'robot-1', { cell: { x: 0, y: 0 }, battery: 98 });
    expect(robot(apply(full, tick()), 'robot-1').battery).toBe(100);
  });

  it('does not charge robots that are not on a charger, or that move', () => {
    const s = withRobot(s0, 'robot-1', { battery: 50 });
    expect(robot(apply(s, tick()), 'robot-1').battery).toBe(50);
    const onCharger = withRobot(s0, 'robot-1', { cell: { x: 0, y: 0 }, battery: 50 });
    const moved = apply(onCharger, tick({ robot: 'robot-1', to: { x: 0, y: 1 } }));
    expect(robot(moved, 'robot-1').battery).toBe(49);
  });

  it('charges a robot that is listed but stays put', () => {
    const s = withRobot(s0, 'robot-1', { cell: { x: 0, y: 0 }, battery: 50 });
    const s1 = apply(s, tick({ robot: 'robot-1', to: { x: 0, y: 0 } }));
    expect(robot(s1, 'robot-1').battery).toBe(55);
  });
});

describe('apply: pallets', () => {
  const s0 = initialWorld(1);
  const aisle4End = { x: 8, y: 8 };

  it('picks a pallet up on arrival at a non-empty aisle end', () => {
    const s = withRobot(s0, 'robot-2', { cell: { x: 8, y: 9 } });
    const s1 = apply(s, tick({ robot: 'robot-2', to: aisle4End, goal: aisle4End }));
    expect(robot(s1, 'robot-2').carrying).toBe(true);
    expect(s1.aisles.find((a) => a.name === 'aisle-4')?.pallets).toBe(1);
  });

  it('does not pick up or deliver when the robot only walks over the cell on its way elsewhere', () => {
    const s = withRobot(s0, 'robot-2', { cell: { x: 8, y: 9 } });
    const past = apply(s, tick({ robot: 'robot-2', to: aisle4End, goal: { x: 8, y: 3 } }));
    expect(robot(past, 'robot-2').carrying).toBe(false);
    expect(past.aisles.find((a) => a.name === 'aisle-4')?.pallets).toBe(2);
    const noGoal = apply(s, tick({ robot: 'robot-2', to: aisle4End }));
    expect(robot(noGoal, 'robot-2').carrying).toBe(false);
    const carrying = withRobot(s0, 'robot-2', { cell: { x: 0, y: 11 }, carrying: true });
    const through = apply(
      carrying,
      tick({ robot: 'robot-2', to: s0.packingStation, goal: { x: 0, y: 13 } }),
    );
    expect(through.delivered).toBe(0);
    expect(robot(through, 'robot-2').carrying).toBe(true);
  });

  it('picks nothing up at an empty aisle end, or when already carrying', () => {
    const empty = {
      ...withRobot(s0, 'robot-2', { cell: { x: 8, y: 9 } }),
      aisles: s0.aisles.map((a) => (a.name === 'aisle-4' ? { ...a, pallets: 0 } : a)),
    };
    expect(
      robot(apply(empty, tick({ robot: 'robot-2', to: aisle4End, goal: aisle4End })), 'robot-2')
        .carrying,
    ).toBe(false);
    const full = withRobot(s0, 'robot-2', { cell: { x: 8, y: 9 }, carrying: true });
    const s1 = apply(full, tick({ robot: 'robot-2', to: aisle4End, goal: aisle4End }));
    expect(s1.aisles.find((a) => a.name === 'aisle-4')?.pallets).toBe(2);
  });

  it('does not pick up when the robot is already standing on the aisle end and waits', () => {
    const s = withRobot(s0, 'robot-2', { cell: aisle4End });
    const s1 = apply(s, tick({ robot: 'robot-2', to: aisle4End, goal: aisle4End }));
    expect(robot(s1, 'robot-2').carrying).toBe(false);
  });

  it('lets two robots arriving together take two pallets, a third gets none', () => {
    const base = {
      ...s0,
      aisles: s0.aisles.map((a) => (a.name === 'aisle-4' ? { ...a, pallets: 1 } : a)),
    };
    const s = withRobot(withRobot(base, 'robot-2', { cell: { x: 8, y: 9 } }), 'robot-3', {
      cell: { x: 8, y: 7 },
    });
    const s1 = apply(
      s,
      tick(
        { robot: 'robot-2', to: aisle4End, goal: aisle4End },
        { robot: 'robot-3', to: aisle4End, goal: aisle4End },
      ),
    );
    expect(robot(s1, 'robot-2').carrying).toBe(true);
    expect(robot(s1, 'robot-3').carrying).toBe(false);
  });

  it('delivers at the packing station and counts it', () => {
    const s = withRobot(s0, 'robot-2', { cell: { x: 0, y: 11 }, carrying: true });
    const s1 = apply(s, tick({ robot: 'robot-2', to: s0.packingStation, goal: s0.packingStation }));
    expect(robot(s1, 'robot-2').carrying).toBe(false);
    expect(s1.delivered).toBe(1);
  });

  it('does not deliver without a pallet', () => {
    const s = withRobot(s0, 'robot-2', { cell: { x: 0, y: 11 } });
    expect(
      apply(s, tick({ robot: 'robot-2', to: s0.packingStation, goal: s0.packingStation }))
        .delivered,
    ).toBe(0);
  });
});

describe('describeTick', () => {
  it('speaks plain English', () => {
    expect(describeTick(tick())).toBe('All robots wait.');
    expect(describeTick(tick({ robot: 'robot-2', to: { x: 8, y: 9 } }))).toBe(
      'Robot 2 moves to (8, 9)',
    );
  });
});
